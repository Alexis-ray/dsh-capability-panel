import path from 'node:path';
import { collectAgyBridgeStatus } from './collectors/bridge.js';
import { collectInstructionsAndMemory, readInstructionContent } from './collectors/instructions.js';
import { collectMcpServers } from './collectors/mcp.js';
import { collectSkills, isSafeSkillName, readSkillContent } from './collectors/skills.js';
import { getService } from './utils.js';

export const BASE_PATH = '/plugins/capability-panel';

const FORBIDDEN_SEGMENT_RE = /(^|[\\/])\.\.($|[\\/])|%2e%2e|%2e\.|\.%2e|%00|\0/i;
const ENV_SEGMENT_RE = /(^|[\\/])\.env($|[\\/.])/i;

/**
 * Validate whether an HTTP Origin header is allowed to access capability-panel
 * read-only endpoints. Only loopback origins and Electron's dsh-app://app are
 * accepted; missing Origin is allowed unless Sec-Fetch-Site is cross-site.
 * @param {string | undefined | null} origin
 * @returns {boolean}
 */
export function isAllowedOrigin(origin) {
  if (origin === undefined) return true;
  if (typeof origin !== 'string') return false;
  const trimmed = origin.trim();
  if (!trimmed || trimmed === 'null') return false;
  if (trimmed === 'dsh-app://app') return true;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }
  if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

function sendJson(res, statusCode, payload, extraHeaders = {}, isHead = false) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  if (isHead) {
    res.end();
  } else {
    res.end(body);
  }
}

function listWorkspaces(ctx) {
  const registry = getService(ctx, 'workspaceRegistry');
  if (!registry || typeof registry.list !== 'function') return [];
  try {
    const items = registry.list();
    if (!Array.isArray(items)) return [];
    return items
      .filter((ws) => ws && typeof ws.path === 'string' && ws.path.trim() !== '')
      .map((ws) => ({
        id: String(ws.id ?? ''),
        name: String(ws.title || ws.name || path.basename(ws.path) || ws.path),
        path: path.resolve(ws.path),
      }));
  } catch {
    return [];
  }
}

function validateCwdQuery(rawCwd) {
  if (rawCwd === null || rawCwd === undefined || rawCwd.trim() === '') {
    return '';
  }
  const trimmed = rawCwd.trim();
  if (FORBIDDEN_SEGMENT_RE.test(trimmed) || ENV_SEGMENT_RE.test(trimmed)) {
    const err = new Error('Forbidden cwd path');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_PATH';
    throw err;
  }
  if (!path.isAbsolute(trimmed)) {
    const err = new Error('cwd must be an absolute path');
    err.statusCode = 400;
    err.code = 'INVALID_CWD';
    throw err;
  }
  return path.resolve(trimmed);
}

/**
 * Create the Node HTTP handler for /plugins/capability-panel/*.
 * @param {{
 *   ctx?: unknown,
 *   dshHome?: string,
 *   agentsHome?: string,
 *   patchPath?: string,
 *   defaultCwd?: string,
 * }} [options]
 */
export function createCapabilityPanelHandler(options = {}) {
  const { ctx, dshHome, agentsHome, patchPath, defaultCwd } = options;

  return async function capabilityPanelHandler(req, res) {
    const method = (req.method || 'GET').toUpperCase();
    const isHead = method === 'HEAD';

    const origin = req.headers?.origin;
    const secFetchSite = String(req.headers?.['sec-fetch-site'] || '').toLowerCase();
    if (!isAllowedOrigin(origin) || secFetchSite === 'cross-site') {
      sendJson(res, 403, { error: 'Forbidden origin', code: 'FORBIDDEN_ORIGIN' }, {}, isHead);
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(
        res,
        405,
        { error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' },
        { Allow: 'GET, HEAD' },
        isHead,
      );
      return;
    }

    const rawUrl = req.url || '/';
    if (FORBIDDEN_SEGMENT_RE.test(rawUrl) || ENV_SEGMENT_RE.test(rawUrl)) {
      sendJson(res, 403, { error: 'Forbidden path', code: 'FORBIDDEN_PATH' }, {}, isHead);
      return;
    }

    let url;
    try {
      url = new URL(rawUrl, 'http://127.0.0.1');
    } catch {
      sendJson(res, 400, { error: 'Malformed URL', code: 'BAD_REQUEST' }, {}, isHead);
      return;
    }

    const pathname = url.pathname;
    if (pathname !== BASE_PATH && !pathname.startsWith(`${BASE_PATH}/`)) {
      sendJson(res, 404, { error: 'Not found', code: 'NOT_FOUND' }, {}, isHead);
      return;
    }

    const subPath = pathname.slice(BASE_PATH.length);
    const workspaces = listWorkspaces(ctx);

    let requestedCwd = '';
    try {
      requestedCwd = validateCwdQuery(url.searchParams.get('cwd'));
    } catch (err) {
      sendJson(
        res,
        err?.statusCode || 400,
        { error: err?.message || 'Invalid cwd', code: err?.code || 'INVALID_CWD' },
        {},
        isHead,
      );
      return;
    }

    const effectiveCwd = requestedCwd || workspaces[0]?.path || defaultCwd || process.cwd();

    if (subPath === '/snapshot') {
      try {
        const [skills, mcp, instrMem, bridge] = await Promise.all([
          collectSkills({ ctx, cwd: effectiveCwd, dshHome, agentsHome }),
          collectMcpServers({ ctx, patchPath, dshHome, cwd: effectiveCwd }),
          collectInstructionsAndMemory({ ctx, cwd: effectiveCwd, dshHome }),
          collectAgyBridgeStatus({ dshHome }),
        ]);

        const warnings = [
          ...(skills.warnings ?? []),
          ...(mcp.warnings ?? []),
          ...(instrMem.warnings ?? []),
          ...(bridge.warnings ?? []),
        ];

        sendJson(
          res,
          200,
          {
            generatedAt: new Date().toISOString(),
            cwd: effectiveCwd,
            workspaces,
            skills,
            mcp,
            instructions: instrMem.instructions,
            memory: instrMem.memory,
            memoryPluginActive: instrMem.memoryPluginActive,
            memoryPlugin: instrMem.memoryPlugin,
            bridge,
            warnings,
          },
          {},
          isHead,
        );
      } catch (err) {
        sendJson(
          res,
          500,
          { error: err?.message || 'Failed to collect capability snapshot', code: 'INTERNAL_ERROR' },
          {},
          isHead,
        );
      }
      return;
    }

    if (subPath.startsWith('/skill/')) {
      const encodedName = subPath.slice('/skill/'.length);
      if (!encodedName || encodedName.includes('/') || encodedName.includes('\\')) {
        sendJson(res, 403, { error: 'Forbidden skill path', code: 'FORBIDDEN_PATH' }, {}, isHead);
        return;
      }

      let skillName;
      try {
        skillName = decodeURIComponent(encodedName);
      } catch {
        sendJson(res, 400, { error: 'Invalid skill name encoding', code: 'BAD_REQUEST' }, {}, isHead);
        return;
      }

      if (FORBIDDEN_SEGMENT_RE.test(skillName) || ENV_SEGMENT_RE.test(skillName) || skillName.includes('/') || skillName.includes('\\')) {
        sendJson(res, 403, { error: 'Forbidden skill name', code: 'FORBIDDEN_PATH' }, {}, isHead);
        return;
      }

      if (!isSafeSkillName(skillName)) {
        sendJson(res, 404, { error: 'Skill not found', code: 'NOT_FOUND' }, {}, isHead);
        return;
      }

      try {
        const result = await readSkillContent({
          ctx,
          name: skillName,
          cwd: effectiveCwd,
          dshHome,
          agentsHome,
        });
        if (!result) {
          sendJson(res, 404, { error: 'Skill not found', code: 'NOT_FOUND' }, {}, isHead);
          return;
        }
        sendJson(res, 200, result, {}, isHead);
      } catch (err) {
        sendJson(
          res,
          500,
          { error: err?.message || 'Failed to read skill content', code: 'INTERNAL_ERROR' },
          {},
          isHead,
        );
      }
      return;
    }

    if (subPath === '/instruction') {
      const scope = url.searchParams.get('scope') || '';
      try {
        const result = await readInstructionContent({
          scope,
          cwd: effectiveCwd,
          dshHome,
        });
        if (!result) {
          sendJson(res, 404, { error: 'Instruction file not found', code: 'NOT_FOUND' }, {}, isHead);
          return;
        }
        sendJson(res, 200, result, {}, isHead);
      } catch (err) {
        sendJson(
          res,
          err?.statusCode || 500,
          { error: err?.message || 'Failed to read instruction', code: err?.code || 'INTERNAL_ERROR' },
          {},
          isHead,
        );
      }
      return;
    }

    sendJson(res, 404, { error: 'Not found', code: 'NOT_FOUND' }, {}, isHead);
  };
}

/**
 * Register the capability-panel prefix route on ctx.webServer.
 * @param {any} ctx
 * @param {object} [options]
 * @returns {() => void} disposer
 */
export function registerCapabilityPanelRoutes(ctx, options = {}) {
  const webServer = getService(ctx, 'webServer');
  if (!webServer || typeof webServer.register !== 'function') {
    throw new Error('dsh-capability-panel: webServer service is unavailable');
  }

  const handler = createCapabilityPanelHandler({ ctx, ...options });
  return webServer.register({
    kind: 'prefix',
    path: BASE_PATH,
    handler,
  });
}
