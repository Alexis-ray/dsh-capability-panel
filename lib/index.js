import { registerCapabilityPanelRoutes } from './web-route.js';

export const name = 'capability-panel';
export const inject = ['webServer'];

export { collectSkills, readSkillContent, parseSkillFrontmatter } from './collectors/skills.js';
export {
  collectMcpServers,
  extractToolDefinitions,
  parseCordisPatchMcpEntries,
  parseCordisWorkspaceMcpEntries,
  parseMcpToolName,
} from './collectors/mcp.js';
export { collectInstructionsAndMemory, readInstructionContent, redactSecrets } from './collectors/instructions.js';
export { collectAgyBridgeStatus } from './collectors/bridge.js';
export { BASE_PATH, isAllowedOrigin, createCapabilityPanelHandler, registerCapabilityPanelRoutes } from './web-route.js';

/**
 * Cordis host plugin entry for dsh-capability-panel.
 * @param {any} ctx
 * @param {object} [config]
 */
export function apply(ctx, config = {}) {
  if (typeof ctx?.effect === 'function') {
    return ctx.effect(
      () => registerCapabilityPanelRoutes(ctx, config),
      'capability-panel: web routes',
    );
  }
  return registerCapabilityPanelRoutes(ctx, config);
}

export default { name, inject, apply };
