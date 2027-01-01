import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  countLines,
  getService,
  normalizeFsPath,
  resolveDshHome,
  stripBom,
  truncateUtf8,
} from '../utils.js';
import { extractToolDefinitions } from './mcp.js';

const DEFAULT_MAX_INSTRUCTION_BYTES = 128 * 1024;
const PREVIEW_CHARS = 400;

/**
 * Redact common credential patterns before returning instruction previews.
 * @param {string} text
 * @returns {string}
 */
export function redactSecrets(text) {
  if (typeof text !== 'string' || text.length === 0) return '';
  return text
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{16,}|gho_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{12,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16})\b/g, '[REDACTED]')
    .replace(/(\bBearer\s+)([A-Za-z0-9._~+/=-]{12,})/gi, '$1[REDACTED]')
    .replace(/^([A-Z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL)[A-Z0-9_]*\s*[=:]\s*)(\S.*)$/gim, '$1[REDACTED]');
}

async function inspectAgentsFile(scope, filePath, extra = {}) {
  try {
    const st = await stat(filePath);
    if (!st.isFile()) {
      return {
        scope,
        path: filePath,
        exists: false,
        bytes: 0,
        lineCount: 0,
        updatedAt: null,
        preview: '',
        ...extra,
      };
    }
    const raw = await readFile(filePath, 'utf8');
    const clean = stripBom(raw);
    const redacted = redactSecrets(clean);
    const preview = redacted.length > PREVIEW_CHARS
      ? `${redacted.slice(0, PREVIEW_CHARS)}...`
      : redacted;

    return {
      scope,
      path: filePath,
      exists: true,
      bytes: st.size,
      lineCount: countLines(clean),
      updatedAt: st.mtime.toISOString(),
      preview,
      ...extra,
    };
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return {
        scope,
        path: filePath,
        exists: false,
        bytes: 0,
        lineCount: 0,
        updatedAt: null,
        preview: '',
        ...extra,
      };
    }
    return {
      scope,
      path: filePath,
      exists: false,
      bytes: 0,
      lineCount: 0,
      updatedAt: null,
      preview: '',
      error: err?.message || String(err),
      ...extra,
    };
  }
}

async function countMarkdownMemories(dirPath) {
  let entries;
  try {
    entries = await readdir(dirPath, { withFileTypes: true });
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return { exists: false, count: 0, index: null };
    }
    throw err;
  }

  let count = 0;
  let hasIndex = false;
  for (const entry of entries) {
    if (!entry.isFile() && !entry.isSymbolicLink()) continue;
    if (entry.name.startsWith('.')) continue;
    if (entry.name === 'MEMORY.md') {
      hasIndex = true;
      continue;
    }
    if (entry.name.toLowerCase().endsWith('.md')) {
      count += 1;
    }
  }

  let index = null;
  if (hasIndex) {
    const indexPath = path.join(dirPath, 'MEMORY.md');
    try {
      const st = await stat(indexPath);
      const raw = await readFile(indexPath, 'utf8');
      index = {
        path: indexPath,
        bytes: st.size,
        lineCount: countLines(raw),
        updatedAt: st.mtime.toISOString(),
      };
    } catch {
      index = null;
    }
  }

  return { exists: true, count, index };
}

/**
 * Determine whether dsh-memory-lite is actually mounted, instead of inferring
 * it from a memory-vault directory that may be a leftover on disk.
 * Signals: profile package.json dependency / dsh.profile.bundles entry, or a
 * live `memory_search` tool exposed through ctx.tools.
 * @param {{ ctx?: unknown, dshHome?: string, profilePackagePath?: string }} [options]
 */
async function detectMemoryPlugin(options = {}) {
  const { ctx, dshHome, profilePackagePath } = options;
  const packagePath = typeof profilePackagePath === 'string' && profilePackagePath.trim() !== ''
    ? path.resolve(profilePackagePath.trim())
    : path.join(resolveDshHome(dshHome), 'profiles', 'desktop', 'package.json');
  const status = {
    active: false,
    dependencyInProfile: false,
    bundleInProfile: false,
    memorySearchTool: false,
    packagePath,
  };

  try {
    const raw = await readFile(packagePath, 'utf8');
    const pkg = JSON.parse(stripBom(raw));
    const deps = pkg && typeof pkg.dependencies === 'object' && pkg.dependencies ? pkg.dependencies : {};
    status.dependencyInProfile = Object.prototype.hasOwnProperty.call(deps, 'dsh-memory-lite');
    const bundles = pkg?.dsh?.profile?.bundles;
    status.bundleInProfile = Array.isArray(bundles) && bundles.includes('dsh-memory-lite');
  } catch {
    // Missing or malformed profile package.json simply means "no profile signal".
  }

  const toolsSvc = getService(ctx, 'tools');
  if (toolsSvc) {
    try {
      const defs = extractToolDefinitions(toolsSvc);
      status.memorySearchTool = defs.some((def) => def && def.name === 'memory_search');
    } catch {
      // Tools service unavailable in this context; leave the signal false.
    }
  }

  status.active = status.dependencyInProfile || status.bundleInProfile || status.memorySearchTool;
  return status;
}

/**
 * Collect AGENTS.md status (global + workspace), memory-vault statistics, and
 * whether the dsh-memory-lite plugin is actually active.
 * @param {{ cwd?: string, dshHome?: string, ctx?: unknown, profilePackagePath?: string }} [options]
 */
export async function collectInstructionsAndMemory(options = {}) {
  const { cwd, dshHome, ctx, profilePackagePath } = options;
  const resolvedDshHome = resolveDshHome(dshHome);
  const resolvedCwd = typeof cwd === 'string' && cwd.trim() !== '' ? path.resolve(cwd.trim()) : '';

  const globalAgentsPath = path.join(resolvedDshHome, 'AGENTS.md');
  const instructions = [await inspectAgentsFile('global', globalAgentsPath)];

  if (resolvedCwd) {
    const projectAgentsPath = path.join(resolvedCwd, 'AGENTS.md');
    const sameAsGlobal = normalizeFsPath(projectAgentsPath) === normalizeFsPath(globalAgentsPath);
    instructions.push(await inspectAgentsFile('project', projectAgentsPath, { sameAsGlobal }));
  }

  const vaultPath = path.join(resolvedDshHome, 'memory-vault');
  const warnings = [];
  let vaultExists = false;

  const globalMem = await countMarkdownMemories(path.join(vaultPath, 'global')).catch((err) => {
    warnings.push(`memory: 读取 global 目录失败: ${err?.message || String(err)}`);
    return { exists: false, count: 0, index: null };
  });
  if (globalMem.exists) vaultExists = true;

  const archiveMem = await countMarkdownMemories(path.join(vaultPath, '.archive')).catch(() => ({
    exists: false,
    count: 0,
    index: null,
  }));
  if (archiveMem.exists) vaultExists = true;

  const projects = [];
  const cwdNorm = normalizeFsPath(resolvedCwd);
  const projectsDir = path.join(vaultPath, 'projects');
  try {
    const projEntries = await readdir(projectsDir, { withFileTypes: true });
    vaultExists = true;
    for (const entry of projEntries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const dir = path.join(projectsDir, entry.name);
      let projectMeta = {};
      try {
        const metaRaw = await readFile(path.join(dir, 'project.json'), 'utf8');
        projectMeta = JSON.parse(stripBom(metaRaw));
      } catch {
        projectMeta = {};
      }
      const counts = await countMarkdownMemories(dir);
      const workspacePath = typeof projectMeta.path === 'string' ? projectMeta.path : '';
      const workspaceName = typeof projectMeta.name === 'string' && projectMeta.name
        ? projectMeta.name
        : (workspacePath ? path.basename(workspacePath) : entry.name);
      const projNorm = normalizeFsPath(workspacePath);
      const isCurrentWorkspace = Boolean(cwdNorm && projNorm && cwdNorm === projNorm);

      projects.push({
        key: entry.name,
        name: workspaceName,
        path: workspacePath,
        count: counts.count,
        updatedAt: counts.index?.updatedAt ?? null,
        hasIndex: Boolean(counts.index),
        isCurrentWorkspace,
      });
    }
  } catch (err) {
    if (!err || (err.code !== 'ENOENT' && err.code !== 'ENOTDIR')) {
      warnings.push(`memory: 扫描 projects 目录失败: ${err?.message || String(err)}`);
    }
  }

  projects.sort((a, b) => {
    if (a.isCurrentWorkspace !== b.isCurrentWorkspace) return a.isCurrentWorkspace ? -1 : 1;
    if (b.count !== a.count) return b.count - a.count;
    return a.name.localeCompare(b.name);
  });

  const projectTotalCount = projects.reduce((acc, p) => acc + p.count, 0);
  const totalCount = globalMem.count + projectTotalCount;
  const memoryPlugin = await detectMemoryPlugin({ ctx, dshHome, profilePackagePath });

  return {
    instructions,
    memory: {
      vaultPath,
      exists: vaultExists,
      globalCount: globalMem.count,
      globalIndex: globalMem.index,
      projectTotalCount,
      totalCount,
      archivedCount: archiveMem.count,
      projects,
      pluginActive: memoryPlugin.active,
    },
    memoryPluginActive: memoryPlugin.active,
    memoryPlugin,
    warnings,
  };
}

/**
 * Strictly read global or workspace AGENTS.md content.
 * Rejects non-whitelisted scopes, traversal/null bytes, or symlinks pointing
 * to anything other than AGENTS.md (e.g. .env).
 * @param {{ scope: string, cwd?: string, dshHome?: string, maxBytes?: number }} options
 */
export async function readInstructionContent(options) {
  const { scope, cwd, dshHome, maxBytes = DEFAULT_MAX_INSTRUCTION_BYTES } = options || {};
  if (scope !== 'global' && scope !== 'project') {
    const err = new Error('scope must be "global" or "project"');
    err.statusCode = 400;
    err.code = 'INVALID_SCOPE';
    throw err;
  }

  let baseDir;
  if (scope === 'global') {
    baseDir = resolveDshHome(dshHome);
  } else {
    if (typeof cwd !== 'string' || cwd.trim() === '' || cwd.includes('\0')) {
      const err = new Error('cwd is required for project instruction');
      err.statusCode = 400;
      err.code = 'INVALID_CWD';
      throw err;
    }
    const trimmed = cwd.trim();
    if (!path.isAbsolute(trimmed)) {
      const err = new Error('cwd must be an absolute path');
      err.statusCode = 403;
      err.code = 'FORBIDDEN_PATH';
      throw err;
    }
    baseDir = path.resolve(trimmed);
  }

  const targetPath = path.join(baseDir, 'AGENTS.md');
  let st;
  try {
    st = await lstat(targetPath);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return null;
    }
    throw err;
  }

  const realTarget = await realpath(targetPath);
  if (path.basename(realTarget).toLowerCase() !== 'agents.md') {
    const err = new Error('Target symlink does not resolve to AGENTS.md');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_TARGET';
    throw err;
  }

  const fileStat = st.isSymbolicLink() ? await stat(realTarget) : st;
  if (!fileStat.isFile()) {
    return null;
  }

  const raw = await readFile(realTarget, 'utf8');
  const clean = stripBom(raw);
  const lineCount = countLines(clean);
  const redacted = redactSecrets(clean);
  const truncatedResult = truncateUtf8(redacted, maxBytes);

  return {
    scope,
    path: targetPath,
    updatedAt: fileStat.mtime.toISOString(),
    lineCount,
    ...truncatedResult,
  };
}
