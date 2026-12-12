import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

test('lib/client.js registers through __ModuleLoader__, injects style and settings.section slot, and cleans up', () => {
  const clientCode = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

  let loadedModule = null;
  const headChildren = [];
  const fakeStyleNodes = new Map();

  const fakeDocument = {
    head: {
      appendChild(el) {
        headChildren.push(el);
        if (el.id) fakeStyleNodes.set(el.id, el);
      },
    },
    getElementById(id) {
      return fakeStyleNodes.get(id) || null;
    },
    createElement(tag) {
      const attrs = {};
      return {
        tagName: tag.toUpperCase(),
        id: '',
        textContent: '',
        parentNode: {
          removeChild(el) {
            if (el.id) fakeStyleNodes.delete(el.id);
          },
        },
        setAttribute(k, v) {
          attrs[k] = v;
        },
        getAttribute(k) {
          return attrs[k];
        },
      };
    },
  };

  const sandbox = {
    window: {
      location: { origin: 'http://127.0.0.1:3000' },
      __ModuleLoader__: {
        load(entry) {
          loadedModule = entry;
        },
      },
    },
    document: fakeDocument,
    URLSearchParams,
    console,
  };

  vm.runInNewContext(clientCode, sandbox);

  assert.ok(loadedModule);
  assert.equal(loadedModule.id, 'dsh-capability-panel');
  assert.equal(typeof loadedModule.factory, 'function');

  let stateIdx = 0;
  const seededSnapshot = {
    generatedAt: '2026-12-12T06:00:00.000Z',
    cwd: 'C:\\DSH_workplace',
    workspaces: [{ id: 'w1', name: 'DSH_workplace', path: 'C:\\DSH_workplace' }],
    skills: {
      items: [
        { name: 'pdf-hub', description: 'Read PDFs', scope: 'user', source: 'user-dsh', sourcePath: 'C:\\Users\\a\\.dsh\\skills\\pdf-hub\\SKILL.md', shadowed: false, lineCount: 152 },
        { name: 'office-docx', description: 'DOCX', scope: 'builtin', source: 'bundled', sourcePath: '', shadowed: false },
      ],
      summary: { total: 2, active: 2, shadowed: 0, byScope: { project: 0, user: 1, builtin: 1, other: 0 } },
    },
    mcp: {
      servers: [
        { serverName: 'matlab', source: 'cordis-patch', status: 'online', transport: 'stdio', commandSummary: 'matlab-mcp', envKeys: ['WINDIR'], toolCount: 1, tools: [{ publicName: 'mcp__matlab__eval', rawName: 'eval', description: 'Evaluate' }] },
      ],
      summary: { total: 1, online: 1, idle: 0, failed: 0, disabled: 0, totalTools: 1 },
    },
    instructions: [
      { scope: 'global', path: 'C:\\Users\\a\\.dsh\\AGENTS.md', exists: true, bytes: 100, lineCount: 5, updatedAt: '2026-12-12T00:00:00.000Z', preview: '# Global' },
    ],
    memory: {
      vaultPath: 'C:\\Users\\a\\.dsh\\memory-vault',
      exists: true,
      globalCount: 10,
      projectTotalCount: 32,
      totalCount: 42,
      archivedCount: 12,
      projects: [{ key: 'f08fff03fd11', name: 'DaFeiYu', path: 'd:/Files/DaFeiYu', count: 32, isCurrentWorkspace: false }],
    },
  };

  let stateHookMode = 'initial';
  const fakeReact = {
    createElement(type, props, ...children) {
      return { type, props, children };
    },
    useState(init) {
      const idx = stateIdx++;
      if (stateHookMode === 'populated') {
        if (idx === 0) return [seededSnapshot, () => {}];
        if (idx === 1) return [false, () => {}];
        if (idx === 9) return [{ matlab: true }, () => {}];
      }
      return [typeof init === 'function' ? init() : init, () => {}];
    },
    useCallback(fn) {
      return fn;
    },
    useEffect() {},
  };

  const clientExports = loadedModule.factory((spec) => {
    if (spec === 'react') return fakeReact;
    throw new Error(`Unexpected require: ${spec}`);
  });

  assert.deepStrictEqual([...clientExports.inject], ['slots']);
  assert.equal(typeof clientExports.apply, 'function');

  const slotRegistrations = [];
  const effectCleanups = [];
  const mockClientCtx = {
    effect(fn) {
      const cleanup = fn();
      if (typeof cleanup === 'function') effectCleanups.push(cleanup);
    },
    slots: {
      inject(slotName, factory) {
        assert.ok(slotName === 'settings.section' || slotName === 'settings.section.icon');
        return factory();
      },
      register(opts, component) {
        slotRegistrations.push({ opts, component });
        return () => {
          opts._disposed = true;
        };
      },
    },
  };

  const dispose = clientExports.apply(mockClientCtx);
  assert.equal(slotRegistrations.length, 2);
  const sectionReg = slotRegistrations.find((r) => r.opts.name === 'settings.section');
  const iconReg = slotRegistrations.find((r) => r.opts.name === 'settings.section.icon');
  assert.ok(sectionReg);
  assert.ok(iconReg);
  assert.equal(sectionReg.opts.id, 'capability-panel');
  assert.equal(sectionReg.opts.order, 60);
  assert.equal(sectionReg.opts.label, '能力总览');
  assert.equal(iconReg.opts.id, 'capability-panel');
  assert.equal(fakeStyleNodes.has('dsh-capability-panel-style'), true);

  const iconVnode = iconReg.component({ size: 16, active: true });
  assert.equal(iconVnode.type, 'svg');
  assert.equal(iconVnode.props.viewBox, '0 0 16 16');
  assert.equal(iconVnode.props.stroke, 'currentColor');

  // Render smoke check on initial loading state and populated state.
  stateIdx = 0;
  stateHookMode = 'initial';
  const vnodeInitial = sectionReg.component({});
  assert.ok(vnodeInitial);
  assert.equal(vnodeInitial.props.className, 'dcp-root');

  stateIdx = 0;
  stateHookMode = 'populated';
  const vnodePopulated = sectionReg.component({});
  assert.ok(vnodePopulated);
  const serializedTree = JSON.stringify(vnodePopulated);
  assert.match(serializedTree, /pdf-hub/);
  assert.match(serializedTree, /office-docx/);
  assert.match(serializedTree, /收起工具/);
  assert.match(serializedTree, /mcp__matlab__eval/);
  assert.match(serializedTree, /DaFeiYu/);

  // Verify cleanup removes slot and style tag.
  dispose();
  for (const fn of effectCleanups) fn();
  assert.equal(sectionReg.opts._disposed, true);
  assert.equal(iconReg.opts._disposed, true);
  assert.equal(fakeStyleNodes.has('dsh-capability-panel-style'), false);
});
