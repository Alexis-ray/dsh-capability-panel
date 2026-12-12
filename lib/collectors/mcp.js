import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getService, resolveDshHome, stripBom } from '../utils.js';

const SENSITIVE_ARG_RE = /(--?(?:token|api[-_]?key|secret|password|auth|credential)\s*[=:]\s*)(\S+)/gi;

/**
 * Strip inline comment outside quoted strings in a YAML line.
 * @param {string} line
 * @returns {string}
 */
function stripYamlComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\' && quote === '"') {
        i += 1;
        continue;
      }
      if (ch === quote) {
        if (quote === "'" && line[i + 1] === "'") {
          i += 1;
          continue;
        }
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function unquoteYamlValue(raw) {
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  if (trimmed.startsWith('!!js')) {
    return trimmed;
  }
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\\\/g, '\\');
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function parseScalarOrBool(raw) {
  const text = unquoteYamlValue(raw);
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (/^-?\d+$/.test(text)) return Number(text);
  return text;
}

function parseInlineArray(raw) {
  const inner = raw.trim().slice(1, -1).trim();
  if (!inner) return [];
  const items = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === ',') {
      if (cur.trim()) items.push(unquoteYamlValue(cur));
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) items.push(unquoteYamlValue(cur));
  return items;
}

function splitYamlKeyValue(text) {
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\' && quote === '"') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ':' && (i + 1 === text.length || /\s/.test(text[i + 1]))) {
      const key = unquoteYamlValue(text.slice(0, i));
      const val = text.slice(i + 1).trim();
      return { key, val };
    }
  }
  return null;
}

/**
 * Safely parse @deepseek-ai/dsh-mcp-client entries out of cordis.patch.yml
 * without evaluating !!js tags or exposing env/header values.
 * @param {string} yamlText
 */
export function parseCordisPatchMcpEntries(yamlText) {
  const lines = stripBom(yamlText).replace(/\r\n?/g, '\n').split('\n');
  const rawEntries = [];

  let i = 0;
  while (i < lines.length) {
    const clean = stripYamlComment(lines[i]);
    if (!clean.trim()) {
      i += 1;
      continue;
    }
    const itemMatch = /^(\s*)-\s+(.*)$/.exec(clean);
    if (!itemMatch) {
      i += 1;
      continue;
    }
    const baseIndent = itemMatch[1].length;
    const firstPart = itemMatch[2].trim();

    if (/^insert\s*:$/.test(firstPart)) {
      i += 1;
      continue;
    }

    // Collect lines belonging to this list entry (all following lines indented deeper than baseIndent).
    const block = [firstPart];
    const blockIndents = [baseIndent + 2];
    let j = i + 1;
    while (j < lines.length) {
      const nextRaw = stripYamlComment(lines[j]);
      if (!nextRaw.trim()) {
        j += 1;
        continue;
      }
      const indent = /^(\s*)/.exec(nextRaw)[1].length;
      if (indent <= baseIndent) break;
      block.push(nextRaw.slice(indent));
      blockIndents.push(indent);
      j += 1;
    }
    i = j;

    const entry = parseSinglePatchEntry(block, blockIndents);
    if (entry && entry.name === '@deepseek-ai/dsh-mcp-client') {
      rawEntries.push(entry);
    }
  }

  return rawEntries;
}

function parseSinglePatchEntry(lines, indents) {
  let id = '';
  let name = '';
  let entryDisabled = false;
  let inConfig = false;
  let configIndent = -1;
  let subSection = null; // 'args' | 'env' | 'headers' | 'other'
  let subIndent = -1;

  const config = {
    serverName: '',
    transport: 'stdio',
    command: '',
    args: [],
    envKeys: [],
    headerKeys: [],
    url: '',
    cwd: '',
    toolCallTimeoutMs: undefined,
    startupTimeoutMs: undefined,
    enabled: true,
    disabled: false,
  };

  for (let idx = 0; idx < lines.length; idx += 1) {
    const text = lines[idx].trim();
    const indent = indents[idx];
    if (!text) continue;

    if (inConfig && indent <= configIndent && idx > 0) {
      inConfig = false;
      subSection = null;
    }

    if (!inConfig) {
      const kv = splitYamlKeyValue(text);
      if (!kv) continue;
      if (kv.key === 'id') id = String(unquoteYamlValue(kv.val));
      else if (kv.key === 'name') name = String(unquoteYamlValue(kv.val));
      else if (kv.key === 'disabled') entryDisabled = kv.val === 'true';
      else if (kv.key === 'config' && kv.val === '') {
        inConfig = true;
        configIndent = indent;
      }
      continue;
    }

    if (subSection && indent <= subIndent) {
      subSection = null;
    }

    if (subSection === 'args') {
      if (text.startsWith('-')) {
        const argVal = text.slice(1).trim();
        config.args.push(String(unquoteYamlValue(argVal)));
      }
      continue;
    }

    if (subSection === 'env') {
      const kv = splitYamlKeyValue(text);
      if (kv && kv.key) config.envKeys.push(kv.key);
      continue;
    }

    if (subSection === 'headers') {
      const kv = splitYamlKeyValue(text);
      if (kv && kv.key) config.headerKeys.push(kv.key);
      continue;
    }

    if (subSection === 'other') {
      continue;
    }

    const kv = splitYamlKeyValue(text);
    if (!kv) continue;
    if (kv.val === '') {
      if (kv.key === 'args' || kv.key === 'env' || kv.key === 'headers') {
        subSection = kv.key;
      } else {
        subSection = 'other';
      }
      subIndent = indent;
      continue;
    }

    switch (kv.key) {
      case 'serverName':
        config.serverName = String(unquoteYamlValue(kv.val));
        break;
      case 'transport':
        config.transport = String(unquoteYamlValue(kv.val));
        break;
      case 'command':
        config.command = String(unquoteYamlValue(kv.val));
        break;
      case 'args':
        if (kv.val.startsWith('[') && kv.val.endsWith(']')) {
          config.args = parseInlineArray(kv.val);
        }
        break;
      case 'url':
        config.url = String(unquoteYamlValue(kv.val));
        break;
      case 'cwd':
        config.cwd = String(unquoteYamlValue(kv.val));
        break;
      case 'toolCallTimeoutMs': {
        const num = Number(unquoteYamlValue(kv.val));
        if (Number.isFinite(num)) config.toolCallTimeoutMs = num;
        break;
      }
      case 'startupTimeoutMs': {
        const num = Number(unquoteYamlValue(kv.val));
        if (Number.isFinite(num)) config.startupTimeoutMs = num;
        break;
      }
      case 'enabled':
        config.enabled = parseScalarOrBool(kv.val) !== false;
        break;
      case 'disabled':
        config.disabled = parseScalarOrBool(kv.val) === true;
        break;
      default:
        break;
    }
  }

  return {
    id,
    name,
    disabled: entryDisabled || config.disabled || !config.enabled,
    ...config,
  };
}

function redactUrlCredentials(rawUrl) {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      parsed.username = parsed.username ? '***' : '';
      parsed.password = parsed.password ? '***' : '';
    }
    if (parsed.search) {
      for (const key of [...parsed.searchParams.keys()]) {
        if (/token|key|secret|auth|pass/i.test(key)) {
          parsed.searchParams.set(key, '[REDACTED]');
        }
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl.replace(SENSITIVE_ARG_RE, '$1[REDACTED]');
  }
}

function formatCommandSummary(entry) {
  if (!entry) return '';
  if (entry.transport === 'streamable-http' || (!entry.command && entry.url)) {
    return redactUrlCredentials(entry.url);
  }
  const parts = [entry.command, ...(Array.isArray(entry.args) ? entry.args : [])]
    .filter((part) => typeof part === 'string' && part.length > 0)
    .map((part) => part.replace(SENSITIVE_ARG_RE, '$1[REDACTED]'));
  return parts.join(' ');
}

function firstLineSummary(text) {
  if (typeof text !== 'string') return '';
  const line = text.trim().split(/\r?\n/)[0]?.trim() ?? '';
  return line.length > 240 ? `${line.slice(0, 237)}...` : line;
}

/**
 * Parse a public MCP tool name (`mcp__<serverName>__<rawName>`).
 * @param {string} publicName
 * @param {string[]} [knownServers]
 * @returns {{ serverName: string, rawName: string } | null}
 */
export function parseMcpToolName(publicName, knownServers = []) {
  if (typeof publicName !== 'string' || !publicName.startsWith('mcp__')) return null;
  const rest = publicName.slice(5);
  if (!rest) return null;

  const sortedKnown = [...knownServers]
    .filter((s) => typeof s === 'string' && s.length > 0)
    .sort((a, b) => b.length - a.length);
  for (const serverName of sortedKnown) {
    const prefix = `${serverName}__`;
    if (rest.startsWith(prefix) && rest.length > prefix.length) {
      return { serverName, rawName: rest.slice(prefix.length) };
    }
  }

  const sepIdx = rest.indexOf('__');
  if (sepIdx <= 0 || sepIdx + 2 >= rest.length) return null;
  return {
    serverName: rest.slice(0, sepIdx),
    rawName: rest.slice(sepIdx + 2),
  };
}

function extractToolDefinitions(toolsSvc) {
  if (!toolsSvc) return [];
  if (typeof toolsSvc.definitions === 'function') {
    const defs = toolsSvc.definitions();
    return Array.isArray(defs) ? defs : [];
  }
  if (typeof toolsSvc.view === 'function') {
    const view = toolsSvc.view();
    if (view?.visible && typeof view.visible.values === 'function') {
      return [...view.visible.values()];
    }
  }
  return [];
}

function mapManagerState(rawStatus) {
  const state = rawStatus && typeof rawStatus === 'object' ? rawStatus.state : undefined;
  if (state === 'connected' || state === 'ready' || state === 'online') {
    return { status: 'online', rawState: state };
  }
  if (state === 'failed' || state === 'error') {
    const lastError = typeof rawStatus.lastError === 'string' && rawStatus.lastError
      ? rawStatus.lastError
      : (typeof rawStatus.reason === 'string' ? rawStatus.reason : 'connection failed');
    return { status: 'failed', rawState: state, error: lastError };
  }
  if (state === 'disabled') {
    return { status: 'disabled', rawState: state };
  }
  return { status: 'idle', rawState: state || 'idle' };
}

/**
 * Collect MCP server inventory by merging:
 *  1) ctx.mcpManager?.list()
 *  2) desktop profile cordis.patch.yml (@deepseek-ai/dsh-mcp-client entries)
 *  3) ctx.tools (mcp__<server>__<tool> definitions)
 * @param {{ ctx?: unknown, patchPath?: string, dshHome?: string }} [options]
 */
export async function collectMcpServers(options = {}) {
  const { ctx, patchPath, dshHome } = options;
  const resolvedDshHome = resolveDshHome(dshHome);
  const resolvedPatchPath = patchPath
    ? path.resolve(patchPath)
    : path.join(resolvedDshHome, 'profiles', 'desktop', 'cordis.patch.yml');

  const warnings = [];
  const managerMap = new Map();
  const patchMap = new Map();

  // 1. Dynamic mcpManager source.
  const mcpManager = getService(ctx, 'mcpManager');
  if (mcpManager && typeof mcpManager.list === 'function') {
    try {
      const list = mcpManager.list();
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && typeof item.name === 'string' && item.name.trim()) {
            managerMap.set(item.name.trim(), item);
          }
        }
      }
    } catch (err) {
      warnings.push(`mcp: ctx.mcpManager.list() 失败: ${err?.message || String(err)}`);
    }
  }

  // 2. Static cordis.patch.yml source.
  try {
    const yamlText = await readFile(resolvedPatchPath, 'utf8');
    const entries = parseCordisPatchMcpEntries(yamlText);
    for (const entry of entries) {
      const serverName = entry.serverName || entry.id;
      if (serverName) {
        patchMap.set(serverName, entry);
      }
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      warnings.push(`mcp: 解析 ${resolvedPatchPath} 失败: ${err?.message || String(err)}`);
    }
  }

  // 3. Live tool registry source.
  const toolsByServer = new Map();
  const knownServerNames = [...new Set([...managerMap.keys(), ...patchMap.keys()])];
  const toolsSvc = getService(ctx, 'tools');
  if (toolsSvc) {
    try {
      const defs = extractToolDefinitions(toolsSvc);
      for (const def of defs) {
        if (!def || typeof def.name !== 'string' || !def.name.startsWith('mcp__')) continue;
        const parsed = parseMcpToolName(def.name, knownServerNames);
        if (!parsed) continue;
        let bucket = toolsByServer.get(parsed.serverName);
        if (!bucket) {
          bucket = [];
          toolsByServer.set(parsed.serverName, bucket);
        }
        bucket.push({
          publicName: def.name,
          rawName: parsed.rawName,
          description: firstLineSummary(def.description),
        });
      }
    } catch (err) {
      warnings.push(`mcp: 读取 ctx.tools 失败: ${err?.message || String(err)}`);
    }
  }

  const orderedNames = [
    ...managerMap.keys(),
    ...[...patchMap.keys()].filter((name) => !managerMap.has(name)),
    ...[...toolsByServer.keys()].filter((name) => !managerMap.has(name) && !patchMap.has(name)).sort(),
  ];

  const servers = [];
  for (const serverName of orderedNames) {
    const mgrItem = managerMap.get(serverName);
    const patchItem = patchMap.get(serverName);
    const tools = (toolsByServer.get(serverName) ?? []).slice().sort((a, b) => a.rawName.localeCompare(b.rawName));

    const source = mgrItem ? 'mcp-manager' : (patchItem ? 'cordis-patch' : 'tools-only');
    const mgrMapped = mgrItem ? mapManagerState(mgrItem.status) : null;

    let status;
    if (patchItem?.disabled || mgrMapped?.status === 'disabled') {
      status = 'disabled';
    } else if (mgrMapped?.status === 'failed') {
      status = 'failed';
    } else if (tools.length > 0 || mgrMapped?.status === 'online') {
      status = 'online';
    } else {
      status = 'idle';
    }

    const transport = patchItem?.transport || (source === 'tools-only' ? 'registered-tools' : 'stdio');
    const serverOut = {
      serverName,
      source,
      status,
      transport,
      commandSummary: formatCommandSummary(patchItem),
      ...(patchItem?.envKeys?.length ? { envKeys: patchItem.envKeys } : {}),
      ...(patchItem?.headerKeys?.length ? { headerKeys: patchItem.headerKeys } : {}),
      ...(patchItem?.cwd ? { cwd: patchItem.cwd } : {}),
      ...(patchItem?.toolCallTimeoutMs !== undefined ? { timeoutMs: patchItem.toolCallTimeoutMs } : {}),
      ...(mgrMapped?.error ? { error: mgrMapped.error } : {}),
      toolCount: tools.length,
      tools,
    };
    servers.push(serverOut);
  }

  const summary = {
    total: servers.length,
    online: servers.filter((s) => s.status === 'online').length,
    idle: servers.filter((s) => s.status === 'idle').length,
    failed: servers.filter((s) => s.status === 'failed').length,
    disabled: servers.filter((s) => s.status === 'disabled').length,
    totalTools: servers.reduce((acc, s) => acc + s.toolCount, 0),
  };

  return {
    servers,
    summary,
    warnings,
  };
}
