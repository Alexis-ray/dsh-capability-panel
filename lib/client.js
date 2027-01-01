window.__ModuleLoader__.load({
  id: 'dsh-capability-panel',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    const React = require('react');
    const h = React.createElement;

    const STYLE_ID = 'dsh-capability-panel-style';
    const BASE_PATH = '/plugins/capability-panel';

    const PANEL_CSS = `
.dcp-root {
  display: flex;
  flex-direction: column;
  gap: 16px;
  color: var(--dsw-alias-label-primary, #e6edf3);
  font-size: 13px;
  line-height: 1.5;
}
.dcp-header {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dcp-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, #e6edf3);
}
.dcp-subtitle {
  margin: 0;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, #8b949e);
}
.dcp-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.dcp-search {
  flex: 1 1 220px;
  height: 32px;
  padding: 0 10px;
  border: 0.5px solid var(--dsw-alias-border-l4, rgba(128,128,128,0.35));
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-bg-layer-3, rgba(128,128,128,0.08));
  color: var(--dsw-alias-label-primary, #e6edf3);
  font: inherit;
}
.dcp-search:focus {
  outline: none;
  border-color: var(--dsw-alias-state-business-primary, #4f8cff);
}
.dcp-select {
  max-width: 240px;
  height: 32px;
  padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l4, rgba(128,128,128,0.35));
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-bg-layer-3, rgba(128,128,128,0.08));
  color: var(--dsw-alias-label-primary, #e6edf3);
  font: inherit;
}
.dcp-btn {
  height: 32px;
  padding: 0 12px;
  border: 0.5px solid var(--dsw-alias-border-l4, rgba(128,128,128,0.35));
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-bg-layer-3, rgba(128,128,128,0.1));
  color: var(--dsw-alias-label-primary, #e6edf3);
  font: inherit;
  cursor: pointer;
}
.dcp-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.2));
}
.dcp-btn:disabled {
  opacity: 0.55;
  cursor: default;
}
.dcp-btn-sm {
  height: 24px;
  padding: 0 8px;
  font-size: 11px;
}
.dcp-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.dcp-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.25));
  background: var(--dsw-alias-bg-module-platform, rgba(128,128,128,0.08));
  color: var(--dsw-alias-label-primary, #e6edf3);
  font-size: 12px;
  cursor: pointer;
}
.dcp-badge.is-active {
  border-color: var(--dsw-alias-state-business-primary, #4f8cff);
  color: var(--dsw-alias-state-business-primary, #4f8cff);
}
.dcp-badge-ok {
  border-color: rgba(63, 185, 80, 0.45);
  color: #3fb950;
  cursor: default;
}
.dcp-badge-warn {
  border-color: rgba(210, 153, 34, 0.55);
  color: #d29922;
  cursor: default;
}
.dcp-warn-banner {
  padding: 10px 12px;
  border-radius: var(--dsw-radius-md, 8px);
  border: 0.5px solid rgba(210, 153, 34, 0.55);
  background: rgba(210, 153, 34, 0.1);
  color: var(--dsw-alias-label-primary, #e6edf3);
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dcp-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.25));
  padding-bottom: 8px;
}
.dcp-tab {
  padding: 4px 10px;
  border-radius: var(--dsw-radius-md, 6px);
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #9ea7b3);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dcp-tab.is-active {
  background: var(--dsw-alias-bg-module-platform, rgba(128,128,128,0.16));
  color: var(--dsw-alias-label-primary, #e6edf3);
  font-weight: 500;
}
.dcp-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dcp-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dcp-section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, #e6edf3);
}
.dcp-group-label {
  margin: 4px 0 0;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--dsw-alias-label-tertiary, #8b949e);
}
.dcp-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: var(--dsw-radius-md, 8px);
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22));
  background: var(--dsw-alias-bg-module-platform, rgba(128,128,128,0.06));
}
.dcp-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dcp-card-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.dcp-name {
  font-weight: 600;
  font-size: 13px;
  word-break: break-word;
}
.dcp-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.3));
  color: var(--dsw-alias-label-secondary, #9ea7b3);
}
.dcp-tag-warn {
  border-color: rgba(245, 158, 11, 0.55);
  color: #f59e0b;
}
.dcp-tag-accent {
  border-color: rgba(79, 140, 255, 0.55);
  color: #60a5fa;
}
.dcp-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
  flex: none;
}
.dcp-dot-online { background: #22c55e; }
.dcp-dot-idle { background: #9ca3af; }
.dcp-dot-failed { background: #ef4444; }
.dcp-dot-disabled { background: #6b7280; opacity: 0.6; }
.dcp-desc {
  margin: 0;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #9ea7b3);
  word-break: break-word;
}
.dcp-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, #8b949e);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  word-break: break-all;
}
.dcp-pre {
  margin: 0;
  padding: 10px;
  max-height: 320px;
  overflow: auto;
  border-radius: var(--dsw-radius-md, 6px);
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22));
  background: var(--dsw-alias-bg-layer-3, rgba(0,0,0,0.2));
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--dsw-alias-label-primary, #e6edf3);
}
.dcp-tool-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 6px;
  border-top: 0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.2));
}
.dcp-tool-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-3, rgba(128,128,128,0.08));
}
.dcp-tool-name {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  font-weight: 500;
}
.dcp-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.dcp-table th, .dcp-table td {
  text-align: left;
  padding: 6px 8px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.2));
}
.dcp-table th {
  color: var(--dsw-alias-label-tertiary, #8b949e);
  font-weight: 500;
}
.dcp-error {
  padding: 10px 12px;
  border-radius: var(--dsw-radius-md, 8px);
  border: 0.5px solid rgba(239, 68, 68, 0.5);
  background: rgba(239, 68, 68, 0.1);
  color: #fca5a5;
  font-size: 12px;
}
.dcp-empty {
  padding: 12px;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, #8b949e);
  border-radius: var(--dsw-radius-md, 8px);
  border: 0.5px dashed var(--dsw-alias-border-l2, rgba(128,128,128,0.25));
}
`;

    function getApiOrigin() {
      if (typeof window !== 'undefined' && window.location && window.location.origin) {
        const origin = window.location.origin;
        if (origin && origin !== 'null' && origin !== 'file://') {
          return origin;
        }
      }
      return '';
    }

    function apiUrl(subPath, params) {
      const base = `${getApiOrigin()}${BASE_PATH}${subPath}`;
      if (!params) return base;
      const qs = new URLSearchParams();
      for (const [key, val] of Object.entries(params)) {
        if (val !== undefined && val !== null && String(val) !== '') {
          qs.set(key, String(val));
        }
      }
      const queryStr = qs.toString();
      return queryStr ? `${base}?${queryStr}` : base;
    }

    async function fetchJson(url) {
      const res = await fetch(url, { method: 'GET', cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      return data;
    }

    function ensureStyleTag() {
      if (typeof document === 'undefined' || !document.head) return () => {};
      let styleEl = document.getElementById(STYLE_ID);
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = STYLE_ID;
        styleEl.setAttribute('data-plugin', 'dsh-capability-panel');
        styleEl.textContent = PANEL_CSS;
        document.head.appendChild(styleEl);
      }
      return () => {
        const existing = document.getElementById(STYLE_ID);
        if (existing && existing.parentNode) {
          existing.parentNode.removeChild(existing);
        }
      };
    }

    function scopeLabel(scope) {
      if (scope === 'project') return '项目级';
      if (scope === 'user') return '用户级';
      if (scope === 'builtin') return '内置';
      return '其他';
    }

    function statusLabel(status) {
      if (status === 'online') return '在线';
      if (status === 'failed') return '异常';
      if (status === 'disabled') return '已禁用';
      return '空闲 / 懒连接';
    }

    function formatBytes(bytes) {
      if (!Number.isFinite(bytes)) return '0 B';
      if (bytes < 1024) return `${bytes} B`;
      return `${(bytes / 1024).toFixed(1)} KB`;
    }

    function formatDate(iso) {
      if (!iso) return '未知';
      try {
        return new Date(iso).toLocaleString();
      } catch {
        return iso;
      }
    }

    function detectClientWorkspaceCwd(ctx) {
      try {
        const wsSvc = typeof ctx?.get === 'function' ? ctx.get('workspaces') : undefined;
        const snap = wsSvc?.state?.getSnapshot?.() || wsSvc?.list?.getSnapshot?.();
        if (snap && snap.current && snap.byId?.[snap.current]?.path) {
          return snap.byId[snap.current].path;
        }
      } catch {
        // Optional browser workspace service; backend handles fallback.
      }
      return '';
    }

    function createCapabilityPanelComponent(ctx) {
      return function CapabilityPanelSection() {
        const [snapshot, setSnapshot] = React.useState(null);
        const [loading, setLoading] = React.useState(true);
        const [error, setError] = React.useState('');
        const [query, setQuery] = React.useState('');
        const [activeTab, setActiveTab] = React.useState('all');
        const [selectedCwd, setSelectedCwd] = React.useState(() => detectClientWorkspaceCwd(ctx));

        const [expandedSkill, setExpandedSkill] = React.useState(null);
        const [skillDetails, setSkillDetails] = React.useState({});
        const [skillLoading, setSkillLoading] = React.useState({});

        const [expandedMcp, setExpandedMcp] = React.useState({});

        const [expandedInstr, setExpandedInstr] = React.useState({});
        const [instrDetails, setInstrDetails] = React.useState({});
        const [instrLoading, setInstrLoading] = React.useState({});

        const loadSnapshot = React.useCallback(async (cwdOverride) => {
          setLoading(true);
          setError('');
          try {
            const targetCwd = cwdOverride !== undefined ? cwdOverride : selectedCwd;
            const data = await fetchJson(apiUrl('/snapshot', targetCwd ? { cwd: targetCwd } : undefined));
            setSnapshot(data);
            if (!targetCwd && data?.cwd) {
              setSelectedCwd(data.cwd);
            }
          } catch (err) {
            setError(err?.message || String(err));
          } finally {
            setLoading(false);
          }
        }, [selectedCwd]);

        React.useEffect(() => {
          loadSnapshot();
        }, [loadSnapshot]);

        const handleRefresh = () => {
          setSkillDetails({});
          setInstrDetails({});
          loadSnapshot(selectedCwd);
        };

        const handleWorkspaceChange = (ev) => {
          const nextCwd = ev?.target?.value || '';
          setSelectedCwd(nextCwd);
          setExpandedSkill(null);
          setSkillDetails({});
          setExpandedInstr({});
          setInstrDetails({});
        };

        const toggleSkillPreview = async (skill) => {
          const key = `${skill.name}::${skill.sourcePath || skill.scope}`;
          if (expandedSkill === key) {
            setExpandedSkill(null);
            return;
          }
          setExpandedSkill(key);
          if (skillDetails[skill.name]) return;
          setSkillLoading((prev) => ({ ...prev, [skill.name]: true }));
          try {
            const detail = await fetchJson(
              apiUrl(`/skill/${encodeURIComponent(skill.name)}`, snapshot?.cwd ? { cwd: snapshot.cwd } : undefined),
            );
            setSkillDetails((prev) => ({ ...prev, [skill.name]: detail }));
          } catch (err) {
            setSkillDetails((prev) => ({
              ...prev,
              [skill.name]: { error: err?.message || String(err) },
            }));
          } finally {
            setSkillLoading((prev) => ({ ...prev, [skill.name]: false }));
          }
        };

        const toggleMcpTools = (serverName) => {
          setExpandedMcp((prev) => ({ ...prev, [serverName]: !prev[serverName] }));
        };

        const toggleInstructionPreview = async (instr) => {
          const scopeKey = instr.scope;
          const nextOpen = !expandedInstr[scopeKey];
          setExpandedInstr((prev) => ({ ...prev, [scopeKey]: nextOpen }));
          if (!nextOpen || instrDetails[scopeKey]) return;
          setInstrLoading((prev) => ({ ...prev, [scopeKey]: true }));
          try {
            const detail = await fetchJson(
              apiUrl('/instruction', {
                scope: scopeKey,
                ...(scopeKey === 'project' && snapshot?.cwd ? { cwd: snapshot.cwd } : {}),
              }),
            );
            setInstrDetails((prev) => ({ ...prev, [scopeKey]: detail }));
          } catch (err) {
            setInstrDetails((prev) => ({
              ...prev,
              [scopeKey]: { error: err?.message || String(err) },
            }));
          } finally {
            setInstrLoading((prev) => ({ ...prev, [scopeKey]: false }));
          }
        };

        const q = query.trim().toLowerCase();
        const skillsAll = snapshot?.skills?.items ?? [];
        const filteredSkills = !q
          ? skillsAll
          : skillsAll.filter((s) =>
            s.name.toLowerCase().includes(q)
            || (s.description || '').toLowerCase().includes(q)
            || (s.sourcePath || '').toLowerCase().includes(q)
            || scopeLabel(s.scope).includes(q));

        const mcpAll = snapshot?.mcp?.servers ?? [];
        const filteredMcp = !q
          ? mcpAll
          : mcpAll.filter((srv) =>
            srv.serverName.toLowerCase().includes(q)
            || (srv.commandSummary || '').toLowerCase().includes(q)
            || (srv.cwd || '').toLowerCase().includes(q)
            || (srv.tools ?? []).some((t) =>
              t.publicName.toLowerCase().includes(q)
              || t.rawName.toLowerCase().includes(q)
              || (t.description || '').toLowerCase().includes(q)));

        const instructionsAll = snapshot?.instructions ?? [];
        const memoryInfo = snapshot?.memory ?? { totalCount: 0, globalCount: 0, projectTotalCount: 0, archivedCount: 0, projects: [] };
        const filteredProjects = !q
          ? (memoryInfo.projects ?? [])
          : (memoryInfo.projects ?? []).filter((p) =>
            (p.name || '').toLowerCase().includes(q)
            || (p.path || '').toLowerCase().includes(q)
            || (p.key || '').toLowerCase().includes(q));

        const skillsActiveCount = snapshot?.skills?.summary?.active ?? skillsAll.filter((s) => !s.shadowed).length;
        const mcpTotalCount = snapshot?.mcp?.summary?.total ?? mcpAll.length;
        const mcpOnlineCount = snapshot?.mcp?.summary?.online ?? mcpAll.filter((s) => s.status === 'online').length;
        const memoryTotalCount = memoryInfo.totalCount ?? 0;

        const workspaces = snapshot?.workspaces ?? [];
        const showSkills = activeTab === 'all' || activeTab === 'skills';
        const showMcp = activeTab === 'all' || activeTab === 'mcp';
        const showInstructions = activeTab === 'all' || activeTab === 'instructions';

        const groupedSkills = ['project', 'user', 'builtin', 'other']
          .map((scope) => ({
            scope,
            label: scopeLabel(scope),
            items: filteredSkills.filter((s) => s.scope === scope),
          }))
          .filter((g) => g.items.length > 0);

        return h('div', { className: 'dcp-root' },
          h('div', { className: 'dcp-header' },
            h('h2', { className: 'dcp-title' }, '能力总览'),
            h('p', { className: 'dcp-subtitle' },
              '只读展示当前已部署的 Skills、MCP 服务与实时工具、指令与记忆分布（不包含插件管理与模型路由设置）。')),

          h('div', { className: 'dcp-toolbar' },
            h('input', {
              type: 'search',
              className: 'dcp-search',
              placeholder: '搜索 Skill 名称、MCP 服务、工具名或工作区...',
              value: query,
              onChange: (e) => setQuery(e.target.value),
            }),
            workspaces.length > 0 && h('select', {
              className: 'dcp-select',
              value: selectedCwd || snapshot?.cwd || '',
              onChange: handleWorkspaceChange,
              title: '切换工作区以查看对应项目级 Skills 与 AGENTS.md',
            }, workspaces.map((ws) =>
              h('option', { key: ws.path, value: ws.path }, `${ws.name} (${ws.path})`))),
            h('button', {
              type: 'button',
              className: 'dcp-btn',
              onClick: handleRefresh,
              disabled: loading,
            }, loading ? '刷新中...' : '刷新')),

          h('div', { className: 'dcp-badges' },
            h('button', {
              type: 'button',
              className: `dcp-badge${activeTab === 'skills' ? ' is-active' : ''}`,
              onClick: () => setActiveTab(activeTab === 'skills' ? 'all' : 'skills'),
            }, `Skills ${skillsActiveCount}`),
            h('button', {
              type: 'button',
              className: `dcp-badge${activeTab === 'mcp' ? ' is-active' : ''}`,
              onClick: () => setActiveTab(activeTab === 'mcp' ? 'all' : 'mcp'),
            }, `MCP ${mcpTotalCount} (在线 ${mcpOnlineCount})`),
            h('button', {
              type: 'button',
              className: `dcp-badge${activeTab === 'instructions' ? ' is-active' : ''}`,
              onClick: () => setActiveTab(activeTab === 'instructions' ? 'all' : 'instructions'),
            }, `记忆 ${memoryTotalCount} 条`),
            snapshot?.bridge?.installed && h('span', {
              className: `dcp-badge ${snapshot.bridge.healthy ? 'dcp-badge-ok' : 'dcp-badge-warn'}`,
              title: snapshot.bridge.healthy
                ? `mcpBridge=true (${snapshot.bridge.mcpConfigScope} / ${snapshot.bridge.mcpBridgeScope}), forwardSystemPrompt=true`
                : (snapshot.bridge.issues || []).join(' '),
            }, snapshot.bridge.healthy
              ? `AGY 桥接就绪 (${snapshot.bridge.mcpConfigScope} / ${snapshot.bridge.mcpBridgeScope})`
              : 'AGY 桥接未就绪')),

          snapshot?.bridge?.installed && !snapshot.bridge.healthy && h('div', { className: 'dcp-warn-banner' },
            h('strong', null, 'Antigravity ↔ DSH 能力桥接未完整开启'),
            ...(snapshot.bridge.issues || []).map((msg, idx) => h('span', { key: idx }, `• ${msg}`))),

          h('div', { className: 'dcp-tabs' },
            [
              { id: 'all', label: '全部' },
              { id: 'skills', label: `Skills (${filteredSkills.length})` },
              { id: 'mcp', label: `MCP 服务 (${filteredMcp.length})` },
              { id: 'instructions', label: '指令与记忆' },
            ].map((tab) =>
              h('button', {
                key: tab.id,
                type: 'button',
                className: `dcp-tab${activeTab === tab.id ? ' is-active' : ''}`,
                onClick: () => setActiveTab(tab.id),
              }, tab.label))),

          error && h('div', { className: 'dcp-error' }, `加载失败：${error}`),

          snapshot?.cwd && h('div', { className: 'dcp-meta' },
            h('span', null, `当前工作区：${snapshot.cwd}`),
            snapshot.generatedAt && h('span', null, `采集时间：${formatDate(snapshot.generatedAt)}`)),

          loading && !snapshot && h('div', { className: 'dcp-empty' }, '正在采集本地能力目录...'),

          snapshot && showSkills && h('section', { className: 'dcp-section' },
            h('div', { className: 'dcp-section-head' },
              h('h3', { className: 'dcp-section-title' }, 'Skills'),
              h('span', { className: 'dcp-tag' }, `有效 ${skillsActiveCount} / 共 ${skillsAll.length}`)),
            groupedSkills.length === 0
              ? h('div', { className: 'dcp-empty' }, q ? '没有匹配的 Skill。' : '未发现已部署的 Skill。')
              : groupedSkills.map((group) =>
                h('div', { key: group.scope, className: 'dcp-section' },
                  h('div', { className: 'dcp-group-label' }, `${group.label} (${group.items.length})`),
                  group.items.map((skill) => {
                    const cardKey = `${skill.name}::${skill.sourcePath || skill.scope}`;
                    const isOpen = expandedSkill === cardKey;
                    const detail = skillDetails[skill.name];
                    const isBusy = Boolean(skillLoading[skill.name]);
                    return h('div', { key: cardKey, className: 'dcp-card' },
                      h('div', { className: 'dcp-card-head' },
                        h('div', { className: 'dcp-card-title-row' },
                          h('span', { className: 'dcp-name' }, skill.name),
                          h('span', { className: 'dcp-tag' }, scopeLabel(skill.scope)),
                          skill.shadowed && h('span', {
                            className: 'dcp-tag dcp-tag-warn',
                            title: skill.shadowedBy ? `已被 ${skill.shadowedBy} 覆盖` : '已被更高优先级覆盖',
                          }, '已被覆盖'),
                          skill.lineCount !== undefined && h('span', { className: 'dcp-tag' }, `${skill.lineCount} 行`)),
                        h('button', {
                          type: 'button',
                          className: 'dcp-btn dcp-btn-sm',
                          onClick: () => toggleSkillPreview(skill),
                        }, isOpen ? '收起正文' : '查看正文')),
                      skill.description && h('p', { className: 'dcp-desc' }, skill.description),
                      skill.sourcePath && h('div', { className: 'dcp-meta' }, skill.sourcePath),
                      isOpen && (isBusy
                        ? h('div', { className: 'dcp-empty' }, '正在读取 SKILL.md...')
                        : detail?.error
                          ? h('div', { className: 'dcp-error' }, detail.error)
                          : detail
                            ? h('div', null,
                              detail.truncated && h('div', { className: 'dcp-meta' }, `已截断至 ${formatBytes(detail.bytes)}（总计 ${formatBytes(detail.totalBytes)}）`),
                              h('pre', { className: 'dcp-pre' }, detail.content || ''))
                            : null));
                  })))),

          snapshot && showMcp && h('section', { className: 'dcp-section' },
            h('div', { className: 'dcp-section-head' },
              h('h3', { className: 'dcp-section-title' }, 'MCP 服务'),
              h('span', { className: 'dcp-tag' }, `${mcpTotalCount} 服务 · ${snapshot?.mcp?.summary?.totalTools ?? 0} 工具`)),
            filteredMcp.length === 0
              ? h('div', { className: 'dcp-empty' }, q ? '没有匹配的 MCP 服务或工具。' : '未配置或发现 MCP 服务。')
              : filteredMcp.map((srv) => {
                const isOpen = Boolean(expandedMcp[srv.serverName]);
                return h('div', { key: srv.serverName, className: 'dcp-card' },
                  h('div', { className: 'dcp-card-head' },
                    h('div', { className: 'dcp-card-title-row' },
                      h('span', { className: `dcp-dot dcp-dot-${srv.status}` }),
                      h('span', { className: 'dcp-name' }, srv.serverName),
                      h('span', { className: 'dcp-tag' }, statusLabel(srv.status)),
                      h('span', { className: 'dcp-tag' }, srv.transport || 'stdio'),
                      h('span', { className: 'dcp-tag' }, srv.source),
                      srv.scope === 'workspace' && h('span', { className: 'dcp-tag dcp-tag-accent' }, '工作区级'),
                      h('span', { className: 'dcp-tag dcp-tag-accent' }, `${srv.toolCount} 工具`),
                      srv.timeoutMs !== undefined && h('span', { className: 'dcp-tag' }, `超时 ${Math.round(srv.timeoutMs / 1000)}s`)),
                    srv.toolCount > 0 && h('button', {
                      type: 'button',
                      className: 'dcp-btn dcp-btn-sm',
                      onClick: () => toggleMcpTools(srv.serverName),
                    }, isOpen ? '收起工具' : `展开工具 (${srv.toolCount})`)),
                  srv.commandSummary && h('div', { className: 'dcp-meta' }, `命令：${srv.commandSummary}`),
                  srv.cwd && h('div', { className: 'dcp-meta' }, `工作区：${srv.cwd}`),
                  srv.workspaces?.length > 0 && h('div', { className: 'dcp-meta' }, `适用工作区：${srv.workspaces.join(' | ')}`),
                  (srv.envKeys?.length > 0 || srv.headerKeys?.length > 0) && h('div', { className: 'dcp-meta' },
                    srv.envKeys?.length > 0 && h('span', null, `ENV 键：${srv.envKeys.join(', ')}`),
                    srv.headerKeys?.length > 0 && h('span', null, `Header 键：${srv.headerKeys.join(', ')}`)),
                  srv.error && h('div', { className: 'dcp-error' }, srv.error),
                  isOpen && srv.tools?.length > 0 && h('div', { className: 'dcp-tool-list' },
                    srv.tools.map((tool) =>
                      h('div', { key: tool.publicName, className: 'dcp-tool-row' },
                        h('span', { className: 'dcp-tool-name' }, tool.publicName),
                        tool.description && h('span', { className: 'dcp-desc' }, tool.description)))));
              })),

          snapshot && showInstructions && h('section', { className: 'dcp-section' },
            h('div', { className: 'dcp-section-head' },
              h('h3', { className: 'dcp-section-title' }, '指令与记忆'),
              h('span', { className: 'dcp-tag' }, `记忆总计 ${memoryTotalCount} 条`)),

            instructionsAll.map((instr) => {
              const isOpen = Boolean(expandedInstr[instr.scope]);
              const detail = instrDetails[instr.scope];
              const isBusy = Boolean(instrLoading[instr.scope]);
              const title = instr.scope === 'global' ? '全局指令 (AGENTS.md)' : '工作区指令 (AGENTS.md)';
              return h('div', { key: `${instr.scope}:${instr.path}`, className: 'dcp-card' },
                h('div', { className: 'dcp-card-head' },
                  h('div', { className: 'dcp-card-title-row' },
                    h('span', { className: 'dcp-name' }, title),
                    h('span', { className: `dcp-tag${instr.exists ? ' dcp-tag-accent' : ''}` },
                      instr.exists ? `${formatBytes(instr.bytes)} · ${instr.lineCount} 行` : '未创建'),
                    instr.sameAsGlobal && h('span', { className: 'dcp-tag' }, '与全局同路径')),
                  instr.exists && h('button', {
                    type: 'button',
                    className: 'dcp-btn dcp-btn-sm',
                    onClick: () => toggleInstructionPreview(instr),
                  }, isOpen ? '收起全文' : '展开全文')),
                h('div', { className: 'dcp-meta' },
                  h('span', null, instr.path),
                  instr.updatedAt && h('span', null, `更新于 ${formatDate(instr.updatedAt)}`)),
                instr.exists && instr.preview && !isOpen && h('pre', { className: 'dcp-pre' }, instr.preview),
                isOpen && (isBusy
                  ? h('div', { className: 'dcp-empty' }, '正在读取 AGENTS.md...')
                  : detail?.error
                    ? h('div', { className: 'dcp-error' }, detail.error)
                    : detail
                      ? h('div', null,
                        detail.truncated && h('div', { className: 'dcp-meta' }, `已截断至 ${formatBytes(detail.bytes)}（总计 ${formatBytes(detail.totalBytes)}）`),
                        h('pre', { className: 'dcp-pre' }, detail.content || ''))
                      : null));
            }),

            h('div', { className: 'dcp-card' },
              h('div', { className: 'dcp-card-head' },
                h('div', { className: 'dcp-card-title-row' },
                  h('span', { className: 'dcp-name' }, '长期记忆库 (memory-vault)'),
                  h('span', { className: `dcp-tag${snapshot?.memoryPluginActive ? ' dcp-tag-accent' : ''}` },
                    snapshot?.memoryPluginActive ? '记忆插件已启用' : '记忆插件未启用'),
                  h('span', { className: 'dcp-tag dcp-tag-accent' }, `活跃 ${memoryTotalCount} 条`),
                  h('span', { className: 'dcp-tag' }, `全局 ${memoryInfo.globalCount ?? 0}`),
                  h('span', { className: 'dcp-tag' }, `项目 ${memoryInfo.projectTotalCount ?? 0}`),
                  h('span', { className: 'dcp-tag' }, `归档 ${memoryInfo.archivedCount ?? 0}`))),
              memoryInfo.vaultPath && h('div', { className: 'dcp-meta' }, memoryInfo.vaultPath),
              filteredProjects.length === 0
                ? h('div', { className: 'dcp-empty' }, q ? '没有匹配的项目记忆目录。' : '暂无项目级记忆目录。')
                : h('table', { className: 'dcp-table' },
                  h('thead', null,
                    h('tr', null,
                      h('th', null, '项目'),
                      h('th', null, '路径'),
                      h('th', null, '记忆条数'))),
                  h('tbody', null,
                    filteredProjects.map((proj) =>
                      h('tr', { key: proj.key },
                        h('td', null,
                          proj.name,
                          proj.isCurrentWorkspace && h('span', { className: 'dcp-tag dcp-tag-accent', style: { marginLeft: '6px' } }, '当前')),
                        h('td', { style: { fontFamily: 'ui-monospace, monospace', fontSize: '11px' } }, proj.path || proj.key),
                        h('td', null, String(proj.count)))))))));
      };
    }

    function CapabilityPanelIcon({ size = 16 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        xmlns: 'http://www.w3.org/2000/svg',
        'aria-hidden': 'true',
        stroke: 'currentColor',
        strokeWidth: 1.3,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      },
      h('path', { d: 'M 2.3 12.0 L 5.6 8.7 L 7.3 10.4 L 4.0 13.7 A 1.202 1.202 0 0 1 2.3 12.0 Z' }),
      h('path', { d: 'M 6.45 9.55 L 11.7 4.3' }),
      h('path', { d: 'M 11.3 3.9 L 12.8 2.1 L 13.9 3.2 L 12.1 4.7 Z' }));
    }

    function apply(ctx) {
      let fallbackDisposeStyle = null;
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => ensureStyleTag(), 'dsh-capability-panel: style');
      } else {
        fallbackDisposeStyle = ensureStyleTag();
      }

      const Component = createCapabilityPanelComponent(ctx);

      const disposeSlot = ctx.slots.inject('settings.section', () => {
        return ctx.slots.register({
          name: 'settings.section',
          id: 'capability-panel',
          order: 60,
          label: '能力总览',
        }, Component);
      });

      const disposeIcon = ctx.slots.inject('settings.section.icon', () => {
        return ctx.slots.register({
          name: 'settings.section.icon',
          id: 'capability-panel',
        }, CapabilityPanelIcon);
      });

      return () => {
        if (typeof disposeIcon === 'function') disposeIcon();
        if (typeof disposeSlot === 'function') disposeSlot();
        if (typeof fallbackDisposeStyle === 'function') fallbackDisposeStyle();
      };
    }

    exports.name = 'dsh-capability-panel-client';
    exports.inject = ['slots'];
    exports.apply = apply;
    return module.exports;
  },
});
