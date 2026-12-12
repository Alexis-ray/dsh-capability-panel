import { access, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  countLines,
  getService,
  normalizeFsPath,
  resolveAgentsHome,
  resolveDshHome,
  stripBom,
  truncateUtf8,
} from '../utils.js';

const DEFAULT_MAX_SKILL_BYTES = 128 * 1024;
const VALID_SKILL_NAME_RE = /^[A-Za-z0-9._-]+$/;

const SOURCE_RANK = new Map([
  ['project-dsh', 100],
  ['project-agents', 200],
  ['runtime', 250],
  ['custom', 300],
  ['user-dsh', 400],
  ['user-agents', 500],
  ['bundled', 600],
  ['builtin', 600],
]);

const SCOPE_ORDER = new Map([
  ['project', 0],
  ['user', 1],
  ['builtin', 2],
  ['other', 3],
]);

function unquoteYamlScalar(raw) {
  const trimmed = raw.trim();
  if (trimmed.length >= 2) {
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      return trimmed
        .slice(1, -1)
        .replace(/\\"/g, '"')
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\r')
        .replace(/\\t/g, '\t')
        .replace(/\\\\/g, '\\');
    }
    if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
      return trimmed.slice(1, -1).replace(/''/g, "'");
    }
  }
  return trimmed;
}

/**
 * Parse YAML frontmatter from a SKILL.md document.
 * Handles UTF-8 BOM, CRLF/LF, quoted scalars, and block scalars (|, >).
 * @param {string} raw
 * @returns {{ attributes: Record<string, string>, body: string }}
 */
export function parseSkillFrontmatter(raw) {
  const clean = stripBom(raw).replace(/\r\n?/g, '\n');
  const match = /^(?:[ \t]*\n)*---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/.exec(clean);
  if (!match) {
    return { attributes: {}, body: clean };
  }

  const headerLines = match[1].split('\n');
  const body = match[2] ?? '';
  const attributes = {};

  for (let i = 0; i < headerLines.length; i += 1) {
    const line = headerLines[i];
    if (!line || /^\s*#/.test(line) || /^\s/.test(line)) continue;
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1];
    const rest = kv[2].trim();

    if (/^[|>][+-]?$/.test(rest)) {
      const fold = rest.startsWith('>');
      const blockLines = [];
      let baseIndent = null;
      while (i + 1 < headerLines.length) {
        const nextLine = headerLines[i + 1];
        if (nextLine.trim() === '') {
          blockLines.push('');
          i += 1;
          continue;
        }
        const indentMatch = /^(\s+)(.*)$/.exec(nextLine);
        if (!indentMatch) break;
        if (baseIndent === null) baseIndent = indentMatch[1].length;
        blockLines.push(nextLine.slice(Math.min(baseIndent, indentMatch[1].length)));
        i += 1;
      }
      const joined = fold
        ? blockLines.map((l) => l.trim()).join(' ').trim()
        : blockLines.join('\n').trim();
      attributes[key] = joined;
    } else if (rest !== '') {
      attributes[key] = unquoteYamlScalar(rest);
    }
  }

  return { attributes, body };
}

function classifyScope({ source, provider, sourcePath, cwdNorm, dshSkillsNorm, agentsSkillsNorm }) {
  if (source === 'project-dsh' || source === 'project-agents') return 'project';
  if (source === 'user-dsh' || source === 'user-agents') return 'user';
  if (source === 'bundled' || source === 'builtin') return 'builtin';
  if (source === 'runtime') {
    const prov = String(provider || '').toLowerCase();
    if (!prov || prov.includes('office') || prov.includes('bundled') || prov.includes('builtin')) {
      return 'builtin';
    }
    return 'other';
  }

  const normPath = normalizeFsPath(sourcePath);
  if (normPath) {
    if (cwdNorm && (normPath.startsWith(path.join(cwdNorm, '.dsh', 'skills')) || normPath.startsWith(path.join(cwdNorm, '.agents', 'skills')))) {
      return 'project';
    }
    if ((dshSkillsNorm && normPath.startsWith(dshSkillsNorm)) || (agentsSkillsNorm && normPath.startsWith(agentsSkillsNorm))) {
      return 'user';
    }
  }

  return 'other';
}

function rankForSource(source, scope) {
  if (SOURCE_RANK.has(source)) return SOURCE_RANK.get(source);
  if (scope === 'project') return 150;
  if (scope === 'user') return 450;
  if (scope === 'builtin') return 600;
  return 700;
}

async function fileExists(targetPath) {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function safeLineCount(targetPath) {
  if (!targetPath) return undefined;
  try {
    const content = await readFile(targetPath, 'utf8');
    return countLines(content);
  } catch {
    return undefined;
  }
}

async function scanSkillRoot(rootDir, meta, warnings) {
  const results = [];
  let entries;
  try {
    entries = await readdir(rootDir, { withFileTypes: true });
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return results;
    }
    warnings.push(`skills: 扫描目录失败 ${rootDir}: ${err?.message || String(err)}`);
    return results;
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullEntryPath = path.join(rootDir, entry.name);
    let isDirectory = entry.isDirectory();
    let isFile = entry.isFile();

    if (entry.isSymbolicLink()) {
      try {
        const st = await stat(fullEntryPath);
        isDirectory = st.isDirectory();
        isFile = st.isFile();
      } catch {
        continue;
      }
    }

    let skillFilePath = '';
    let fallbackName = '';

    if (isDirectory) {
      const candidate = path.join(fullEntryPath, 'SKILL.md');
      if (await fileExists(candidate)) {
        skillFilePath = candidate;
        fallbackName = entry.name;
      }
    } else if (isFile && entry.name.toLowerCase().endsWith('.md')) {
      if (entry.name.toLowerCase() === 'readme.md') continue;
      skillFilePath = fullEntryPath;
      fallbackName = entry.name.slice(0, -3);
    }

    if (!skillFilePath) continue;

    try {
      const raw = await readFile(skillFilePath, 'utf8');
      const clean = stripBom(raw);
      const { attributes } = parseSkillFrontmatter(clean);
      const name = (attributes.name || fallbackName || '').trim();
      if (!name) continue;
      const description = (attributes.description || '').trim();
      const whenToUse = (attributes.whenToUse || attributes.when_to_use || attributes['when-to-use'] || '').trim();
      results.push({
        name,
        description,
        ...(whenToUse ? { whenToUse } : {}),
        scope: meta.scope,
        source: meta.source,
        provider: 'filesystem',
        sourcePath: skillFilePath,
        rank: meta.rank,
        lineCount: countLines(clean),
      });
    } catch (err) {
      warnings.push(`skills: 读取技能失败 ${skillFilePath}: ${err?.message || String(err)}`);
    }
  }

  return results;
}

/**
 * Collect deployed skills by merging ctx.skills.snapshot({ cwd }) and
 * direct read-only scans of project/user skill roots, computing shadow status.
 * @param {{ ctx?: unknown, cwd?: string, dshHome?: string, agentsHome?: string }} [options]
 */
export async function collectSkills(options = {}) {
  const { ctx, cwd, dshHome, agentsHome } = options;
  const resolvedDshHome = resolveDshHome(dshHome);
  const resolvedAgentsHome = resolveAgentsHome(agentsHome);
  const resolvedCwd = typeof cwd === 'string' && cwd.trim() !== '' ? path.resolve(cwd.trim()) : '';

  const cwdNorm = normalizeFsPath(resolvedCwd);
  const dshSkillsNorm = normalizeFsPath(path.join(resolvedDshHome, 'skills'));
  const agentsSkillsNorm = normalizeFsPath(path.join(resolvedAgentsHome, 'skills'));

  const warnings = [];
  const rawCandidates = [];

  // 1. Host SkillRegistry snapshot (captures bundled skills such as office-* and runtime skills).
  const skillsSvc = getService(ctx, 'skills');
  if (skillsSvc) {
    try {
      const snap = typeof skillsSvc.snapshot === 'function'
        ? await skillsSvc.snapshot(resolvedCwd ? { cwd: resolvedCwd } : {})
        : { skills: typeof skillsSvc.list === 'function' ? await skillsSvc.list(resolvedCwd ? { cwd: resolvedCwd } : {}) : [] };
      const svcSkills = Array.isArray(snap?.skills) ? snap.skills : [];
      for (const s of svcSkills) {
        if (!s || typeof s.name !== 'string' || !s.name.trim()) continue;
        const source = typeof s.source === 'string' ? s.source : 'builtin';
        const sourcePath = typeof s.path === 'string' ? s.path : '';
        const scope = classifyScope({
          source,
          provider: s.provider,
          sourcePath,
          cwdNorm,
          dshSkillsNorm,
          agentsSkillsNorm,
        });
        const lineCount = sourcePath ? await safeLineCount(sourcePath) : undefined;
        rawCandidates.push({
          name: s.name.trim(),
          description: typeof s.description === 'string' ? s.description.trim() : '',
          ...(typeof s.whenToUse === 'string' && s.whenToUse.trim() ? { whenToUse: s.whenToUse.trim() } : {}),
          scope,
          source,
          provider: typeof s.provider === 'string' ? s.provider : 'skills',
          sourcePath,
          rank: rankForSource(source, scope),
          ...(lineCount !== undefined ? { lineCount } : {}),
        });
      }
    } catch (err) {
      warnings.push(`skills: ctx.skills 读取失败: ${err?.message || String(err)}`);
    }
  }

  // 2. Direct filesystem roots (desktop profile disables host-level skill-filesystem,
  //    so scanning these roots keeps project/user skills visible in Settings).
  const roots = [];
  if (resolvedCwd) {
    roots.push({ dir: path.join(resolvedCwd, '.dsh', 'skills'), scope: 'project', source: 'project-dsh', rank: 100 });
    roots.push({ dir: path.join(resolvedCwd, '.agents', 'skills'), scope: 'project', source: 'project-agents', rank: 200 });
  }
  roots.push({ dir: path.join(resolvedDshHome, 'skills'), scope: 'user', source: 'user-dsh', rank: 400 });
  roots.push({ dir: path.join(resolvedAgentsHome, 'skills'), scope: 'user', source: 'user-agents', rank: 500 });

  for (const root of roots) {
    const found = await scanSkillRoot(root.dir, root, warnings);
    rawCandidates.push(...found);
  }

  // 3. Deduplicate exact same (name, sourcePath) entries before computing shadowed flags.
  const dedupedMap = new Map();
  for (const item of rawCandidates) {
    const pathKey = normalizeFsPath(item.sourcePath);
    const dedupKey = pathKey
      ? `${item.name}::path::${pathKey}`
      : `${item.name}::virtual::${item.source}::${item.provider}`;
    const existing = dedupedMap.get(dedupKey);
    if (!existing) {
      dedupedMap.set(dedupKey, { ...item });
    } else {
      dedupedMap.set(dedupKey, {
        ...existing,
        description: existing.description || item.description,
        whenToUse: existing.whenToUse || item.whenToUse,
        lineCount: existing.lineCount ?? item.lineCount,
        rank: Math.min(existing.rank, item.rank),
      });
    }
  }

  // 4. Compute shadowing per skill name.
  const byName = new Map();
  for (const item of dedupedMap.values()) {
    let list = byName.get(item.name);
    if (!list) {
      list = [];
      byName.set(item.name, list);
    }
    list.push(item);
  }

  const items = [];
  for (const group of byName.values()) {
    group.sort((a, b) => a.rank - b.rank || String(a.sourcePath).localeCompare(String(b.sourcePath)));
    const winner = group[0];
    for (let i = 0; i < group.length; i += 1) {
      const entry = group[i];
      const shadowed = i > 0;
      const out = {
        name: entry.name,
        description: entry.description,
        ...(entry.whenToUse ? { whenToUse: entry.whenToUse } : {}),
        scope: entry.scope,
        source: entry.source,
        sourcePath: entry.sourcePath,
        shadowed,
        ...(shadowed ? { shadowedBy: winner.sourcePath || `${winner.scope}:${winner.source}` } : {}),
        ...(entry.lineCount !== undefined ? { lineCount: entry.lineCount } : {}),
      };
      items.push(out);
    }
  }

  items.sort((a, b) => {
    const scopeDiff = (SCOPE_ORDER.get(a.scope) ?? 9) - (SCOPE_ORDER.get(b.scope) ?? 9);
    if (scopeDiff !== 0) return scopeDiff;
    if (a.shadowed !== b.shadowed) return a.shadowed ? 1 : -1;
    return a.name.localeCompare(b.name);
  });

  const byScope = { project: 0, user: 0, builtin: 0, other: 0 };
  let active = 0;
  let shadowed = 0;
  for (const item of items) {
    if (Object.hasOwn(byScope, item.scope)) {
      byScope[item.scope] += 1;
    } else {
      byScope.other += 1;
    }
    if (item.shadowed) shadowed += 1;
    else active += 1;
  }

  return {
    items,
    summary: {
      total: items.length,
      active,
      shadowed,
      byScope,
    },
    warnings,
  };
}

/**
 * Validate a requested skill name against path-traversal characters.
 * @param {unknown} name
 * @returns {boolean}
 */
export function isSafeSkillName(name) {
  if (typeof name !== 'string' || name.length === 0 || name.length > 200) return false;
  if (name === '.' || name === '..' || name.includes('..')) return false;
  return VALID_SKILL_NAME_RE.test(name);
}

/**
 * Read the content of a registered skill only (never arbitrary paths).
 * @param {{ ctx?: unknown, name: string, cwd?: string, dshHome?: string, agentsHome?: string, maxBytes?: number }} options
 */
export async function readSkillContent(options) {
  const { ctx, name, cwd, dshHome, agentsHome, maxBytes = DEFAULT_MAX_SKILL_BYTES } = options || {};
  if (!isSafeSkillName(name)) {
    return null;
  }

  const snapshot = await collectSkills({ ctx, cwd, dshHome, agentsHome });
  const match = snapshot.items.find((item) => item.name === name && !item.shadowed)
    ?? snapshot.items.find((item) => item.name === name);
  if (!match) {
    return null;
  }

  let rawText;
  if (match.sourcePath) {
    try {
      rawText = await readFile(match.sourcePath, 'utf8');
    } catch {
      rawText = undefined;
    }
  }

  if (rawText === undefined) {
    const skillsSvc = getService(ctx, 'skills');
    if (skillsSvc && typeof skillsSvc.get === 'function') {
      try {
        const resolvedCwd = typeof cwd === 'string' && cwd.trim() !== '' ? path.resolve(cwd.trim()) : undefined;
        const def = await skillsSvc.get(name, resolvedCwd ? { cwd: resolvedCwd } : {});
        if (def && typeof def.content === 'string') {
          rawText = def.content;
        }
      } catch {
        rawText = undefined;
      }
    }
  }

  if (rawText === undefined) {
    return null;
  }

  const clean = stripBom(rawText);
  const lineCount = countLines(clean);
  const truncatedResult = truncateUtf8(clean, maxBytes);

  return {
    name: match.name,
    scope: match.scope,
    source: match.source,
    sourcePath: match.sourcePath,
    shadowed: match.shadowed,
    lineCount,
    ...truncatedResult,
  };
}
