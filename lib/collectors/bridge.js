import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveDshHome } from '../utils.js';

function parseBool(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'true' || lower === '1' || lower === 'yes' || lower === 'on') return true;
    if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'off') return false;
  }
  return undefined;
}

async function readJsonSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Inspect dsh-agy-link reverse MCP bridge & system-prompt forwarding status
 * (strictly read-only, never reads credentials/pool.json).
 *
 * @param {{ dshHome?: string, profilePkgPath?: string }} [options]
 */
export async function collectAgyBridgeStatus(options = {}) {
  const home = resolveDshHome(options.dshHome);
  const pkgPath = options.profilePkgPath || path.join(home, 'profiles', 'desktop', 'package.json');
  const overridesPath = path.join(home, 'agy-link', 'runtime-overrides.json');

  const pkg = await readJsonSafe(pkgPath);
  const installed = Boolean(
    pkg?.dependencies?.['dsh-agy-link'] ||
      (Array.isArray(pkg?.dsh?.profile?.bundles) && pkg.dsh.profile.bundles.includes('dsh-agy-link')),
  );

  if (!installed) {
    return {
      installed: false,
      healthy: true,
      mcpBridge: false,
      forwardSystemPrompt: false,
      mcpBridgeScope: 'all',
      mcpConfigScope: 'global',
      mcpAlwaysLoadMaxBytes: 0,
      overridesPath,
      issues: [],
      warnings: [],
    };
  }

  const overrides = (await readJsonSafe(overridesPath)) || {};
  const mcpBridge = parseBool(overrides.mcpBridge) ?? false;
  const forwardSystemPrompt = parseBool(overrides.forwardSystemPrompt) ?? false;
  const mcpBridgeScope = typeof overrides.mcpBridgeScope === 'string' && overrides.mcpBridgeScope ? overrides.mcpBridgeScope : 'all';
  const mcpConfigScope = typeof overrides.mcpConfigScope === 'string' && overrides.mcpConfigScope ? overrides.mcpConfigScope : 'global';
  const mcpAlwaysLoadMaxBytes =
    typeof overrides.mcpAlwaysLoadMaxBytes === 'number' && Number.isFinite(overrides.mcpAlwaysLoadMaxBytes)
      ? overrides.mcpAlwaysLoadMaxBytes
      : 0;

  const issues = [];
  if (!mcpBridge) {
    issues.push('dsh-agy-link 未开启反向 MCP 桥（mcpBridge=false）：Antigravity 模型无法调用子代理、长期记忆、MCP 服务与 Skills。');
  }
  if (!forwardSystemPrompt) {
    issues.push('dsh-agy-link 未开启指令透传（forwardSystemPrompt=false）：AGENTS.md 与常驻记忆索引不会注入 Antigravity 会话。');
  }

  const healthy = issues.length === 0;
  return {
    installed: true,
    healthy,
    mcpBridge,
    forwardSystemPrompt,
    mcpBridgeScope,
    mcpConfigScope,
    mcpAlwaysLoadMaxBytes,
    overridesPath,
    issues,
    warnings: issues,
  };
}
