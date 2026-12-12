import os from 'node:os';
import path from 'node:path';

/**
 * Safely retrieve an optional Cordis service without throwing on undeclared
 * property access in Cordis 4.1+.
 * @param {unknown} ctx
 * @param {string} key
 * @returns {any}
 */
export function getService(ctx, key) {
  if (!ctx || typeof ctx !== 'object') return undefined;
  if (typeof ctx.get === 'function') {
    try {
      return ctx.get(key);
    } catch {
      return undefined;
    }
  }
  try {
    return ctx[key];
  } catch {
    return undefined;
  }
}

/**
 * Resolve the DSH home directory.
 * @param {string} [dshHome]
 * @returns {string}
 */
export function resolveDshHome(dshHome) {
  if (typeof dshHome === 'string' && dshHome.trim() !== '') {
    return path.resolve(dshHome.trim());
  }
  if (typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== '') {
    return path.resolve(process.env.DSH_HOME.trim());
  }
  return path.join(os.homedir(), '.dsh');
}

/**
 * Resolve the shared agents home directory (~/.agents).
 * @param {string} [agentsHome]
 * @returns {string}
 */
export function resolveAgentsHome(agentsHome) {
  if (typeof agentsHome === 'string' && agentsHome.trim() !== '') {
    return path.resolve(agentsHome.trim());
  }
  if (typeof process.env.DSH_AGENTS_HOME === 'string' && process.env.DSH_AGENTS_HOME.trim() !== '') {
    return path.resolve(process.env.DSH_AGENTS_HOME.trim());
  }
  return path.join(os.homedir(), '.agents');
}

/**
 * Strip a leading UTF-8 BOM (U+FEFF) if present.
 * @param {string} text
 * @returns {string}
 */
export function stripBom(text) {
  if (typeof text !== 'string') return '';
  return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
}

/**
 * Normalize CRLF/CR line endings to LF and count lines.
 * @param {string} text
 * @returns {number}
 */
export function countLines(text) {
  const clean = stripBom(text).replace(/\r\n?/g, '\n');
  if (clean.length === 0) return 0;
  const trimmed = clean.endsWith('\n') ? clean.slice(0, -1) : clean;
  if (trimmed.length === 0) return 1;
  return trimmed.split('\n').length;
}

/**
 * Canonical filesystem path comparison key (case-insensitive on Windows).
 * @param {string | undefined | null} targetPath
 * @returns {string}
 */
export function normalizeFsPath(targetPath) {
  if (typeof targetPath !== 'string' || targetPath.trim() === '') return '';
  const resolved = path.resolve(targetPath.trim());
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Truncate UTF-8 text cleanly so output byte length never exceeds maxBytes and
 * multi-byte characters / surrogate pairs are never split.
 * @param {string} text
 * @param {number} [maxBytes=131072]
 * @returns {{ content: string, bytes: number, totalBytes: number, truncated: boolean }}
 */
export function truncateUtf8(text, maxBytes = 131072) {
  const clean = stripBom(text);
  const buf = Buffer.from(clean, 'utf8');
  const totalBytes = buf.length;
  if (totalBytes <= maxBytes) {
    return {
      content: clean,
      bytes: totalBytes,
      totalBytes,
      truncated: false,
    };
  }

  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const slice = clean.slice(0, mid);
    if (Buffer.byteLength(slice, 'utf8') <= maxBytes) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  // Avoid leaving a dangling high surrogate at the end of the slice.
  if (lo > 0) {
    const code = clean.charCodeAt(lo - 1);
    if (code >= 0xD800 && code <= 0xDBFF) {
      lo -= 1;
    }
  }

  const content = clean.slice(0, lo);
  return {
    content,
    bytes: Buffer.byteLength(content, 'utf8'),
    totalBytes,
    truncated: true,
  };
}
