import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  collectAgyBridgeStatus,
  collectInstructionsAndMemory,
  collectMcpServers,
  collectSkills,
  extractToolDefinitions,
  parseCordisPatchMcpEntries,
  parseCordisWorkspaceMcpEntries,
  parseMcpToolName,
  parseSkillFrontmatter,
  readInstructionContent,
  readSkillContent,
} from '../lib/index.js';

function makeTempDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('parseSkillFrontmatter strips UTF-8 BOM, handles CRLF and multiline scalars', () => {
  const raw = '\uFEFF---\r\nname: pdf-hub\r\ndescription: "Read PDFs safely"\r\nwhenToUse: |\r\n  Line one\r\n  Line two\r\n---\r\n# Body\r\nHello';
  const parsed = parseSkillFrontmatter(raw);
  assert.equal(parsed.attributes.name, 'pdf-hub');
  assert.equal(parsed.attributes.description, 'Read PDFs safely');
  assert.equal(parsed.attributes.whenToUse, 'Line one\nLine two');
  assert.match(parsed.body, /^# Body/);
});

test('collectSkills merges ctx.skills.snapshot and filesystem roots, computes shadowing, and gracefully handles missing dirs', async () => {
  const tmp = makeTempDir('dcp-skills-');
  try {
    const dshHome = path.join(tmp, 'dsh');
    const agentsHome = path.join(tmp, 'agents');
    const cwd = path.join(tmp, 'workspace');

    mkdirSync(path.join(cwd, '.dsh', 'skills', 'shared-tool'), { recursive: true });
    mkdirSync(path.join(dshHome, 'skills', 'shared-tool'), { recursive: true });
    mkdirSync(path.join(dshHome, 'skills', 'user-only'), { recursive: true });

    const projectSkillPath = path.join(cwd, '.dsh', 'skills', 'shared-tool', 'SKILL.md');
    writeFileSync(
      projectSkillPath,
      '\uFEFF---\r\nname: shared-tool\r\ndescription: Project override\r\n---\r\nProject body\r\n',
      'utf8',
    );
    writeFileSync(
      path.join(dshHome, 'skills', 'shared-tool', 'SKILL.md'),
      '---\nname: shared-tool\ndescription: User baseline\n---\nUser body\n',
      'utf8',
    );
    writeFileSync(
      path.join(dshHome, 'skills', 'user-only', 'SKILL.md'),
      '---\nname: user-only\ndescription: User skill\n---\nOnly user\n',
      'utf8',
    );

    const mockCtx = {
      get(key) {
        if (key !== 'skills') return undefined;
        return {
          async snapshot() {
            return {
              skills: [
                {
                  name: 'office-docx',
                  description: 'Create Word documents',
                  source: 'bundled',
                  provider: 'skill-office',
                  path: '',
                },
                {
                  name: 'shared-tool',
                  description: 'Project override',
                  source: 'project-dsh',
                  provider: 'filesystem',
                  path: projectSkillPath,
                },
              ],
            };
          },
          async get(name) {
            if (name === 'office-docx') {
              return { name: 'office-docx', content: '# Office DOCX\nVirtual content' };
            }
            return undefined;
          },
        };
      },
    };

    const result = await collectSkills({ ctx: mockCtx, cwd, dshHome, agentsHome });
    assert.equal(result.warnings.length, 0);

    // shared-tool from ctx.skills and project-dsh path should deduplicate into 1 active + 1 shadowed user item.
    const sharedItems = result.items.filter((i) => i.name === 'shared-tool');
    assert.equal(sharedItems.length, 2);
    assert.equal(sharedItems[0].scope, 'project');
    assert.equal(sharedItems[0].shadowed, false);
    assert.equal(sharedItems[1].scope, 'user');
    assert.equal(sharedItems[1].shadowed, true);

    const builtin = result.items.find((i) => i.name === 'office-docx');
    assert.ok(builtin);
    assert.equal(builtin.scope, 'builtin');
    assert.equal(builtin.shadowed, false);

    assert.equal(result.summary.active, 3);
    assert.equal(result.summary.shadowed, 1);

    // readSkillContent reads registered disk skill, virtual skill, rejects unregistered, and truncates at maxBytes.
    const diskRead = await readSkillContent({ ctx: mockCtx, name: 'shared-tool', cwd, dshHome, agentsHome });
    assert.ok(diskRead);
    assert.match(diskRead.content, /Project body/);
    assert.equal(diskRead.truncated, false);

    const virtualRead = await readSkillContent({ ctx: mockCtx, name: 'office-docx', cwd, dshHome, agentsHome });
    assert.ok(virtualRead);
    assert.match(virtualRead.content, /Virtual content/);

    const missing = await readSkillContent({ ctx: mockCtx, name: 'does-not-exist', cwd, dshHome, agentsHome });
    assert.equal(missing, null);

    const traversal = await readSkillContent({ ctx: mockCtx, name: '../AGENTS.md', cwd, dshHome, agentsHome });
    assert.equal(traversal, null);

    // 128 KB truncation check using a large skill file.
    mkdirSync(path.join(dshHome, 'skills', 'huge-skill'), { recursive: true });
    writeFileSync(
      path.join(dshHome, 'skills', 'huge-skill', 'SKILL.md'),
      '---\nname: huge-skill\ndescription: Big\n---\n' + '中文测试A'.repeat(25000),
      'utf8',
    );
    const bigRead = await readSkillContent({ ctx: mockCtx, name: 'huge-skill', cwd, dshHome, agentsHome, maxBytes: 1024 });
    assert.ok(bigRead);
    assert.equal(bigRead.truncated, true);
    assert.ok(bigRead.bytes <= 1024);
    assert.ok(bigRead.totalBytes > 1024);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('collectMcpServers parses cordis.patch.yml with !!js, redacts env/headers values, and merges mcpManager + ctx.tools', async () => {
  const tmp = makeTempDir('dcp-mcp-');
  try {
    const patchPath = path.join(tmp, 'cordis.patch.yml');
    const patchYaml = `
- insert:
    - id: tool-bash
      name: '@deepseek-ai/dsh-tool-bash'
      disabled: !!js process.platform === 'win32'
- insert:
    - id: mcp-matlab
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: matlab
        transport: stdio
        command: 'C:\\tools\\matlab-mcp.exe'
        args:
          - '--api-key=super-secret-value'
          - '--mode=auto'
        env:
          WINDIR: 'C:\\Windows'
          SECRET_TOKEN: 'sk-should-never-appear'
        toolCallTimeoutMs: 120000
    - id: mcp-pb
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: pb-mcp
        transport: stdio
        command: 'D:\\anaconda3\\python.exe'
        args:
          - 'D:\\Files\\Poly Bridge\\pb_mcp.py'
        cwd: 'D:\\Files\\Poly Bridge'
    - id: mcp-http
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: remote-http
        transport: streamable-http
        url: 'https://user:pass@example.com/mcp?token=topsecret'
        headers:
          Authorization: 'Bearer very-secret'
        disabled: true
`;
    writeFileSync(patchPath, patchYaml, 'utf8');

    const parsed = parseCordisPatchMcpEntries(patchYaml);
    assert.equal(parsed.length, 3);
    assert.deepEqual(parsed[0].envKeys, ['WINDIR', 'SECRET_TOKEN']);
    assert.deepEqual(parsed[2].headerKeys, ['Authorization']);
    assert.equal(parsed[2].disabled, true);

    assert.deepEqual(parseMcpToolName('mcp__matlab__run_script', ['matlab', 'pb-mcp']), {
      serverName: 'matlab',
      rawName: 'run_script',
    });

    const mockCtx = {
      get(key) {
        if (key === 'mcpManager') {
          return {
            list() {
              return [
                { name: 'matlab', configured: true, status: { state: 'connected' } },
                { name: 'dynamic-only', configured: false, status: { state: 'failed', lastError: 'spawn ENOENT' } },
              ];
            },
          };
        }
        if (key === 'tools') {
          return {
            definitions() {
              return [
                { name: 'mcp__matlab__eval', description: 'Evaluate MATLAB expression\nDetails...' },
                { name: 'mcp__matlab__plot', description: 'Plot figure' },
                { name: 'mcp__tools-srv__ping', description: 'Ping from tools only' },
                { name: 'read', description: 'Builtin read tool' },
              ];
            },
          };
        }
        return undefined;
      },
    };

    const res = await collectMcpServers({ ctx: mockCtx, patchPath });
    const serialized = JSON.stringify(res);
    assert.equal(serialized.includes('sk-should-never-appear'), false);
    assert.equal(serialized.includes('super-secret-value'), false);
    assert.equal(serialized.includes('very-secret'), false);
    assert.equal(serialized.includes('topsecret'), false);
    assert.equal(serialized.includes(':pass@'), false);

    const matlab = res.servers.find((s) => s.serverName === 'matlab');
    assert.equal(matlab.status, 'online');
    assert.equal(matlab.source, 'mcp-manager');
    assert.equal(matlab.toolCount, 2);
    assert.deepEqual(matlab.envKeys, ['WINDIR', 'SECRET_TOKEN']);

    const pb = res.servers.find((s) => s.serverName === 'pb-mcp');
    assert.equal(pb.status, 'idle');
    assert.equal(pb.source, 'cordis-patch');
    assert.equal(pb.cwd, 'D:\\Files\\Poly Bridge');

    const remoteHttp = res.servers.find((s) => s.serverName === 'remote-http');
    assert.equal(remoteHttp.status, 'disabled');

    const dynFailed = res.servers.find((s) => s.serverName === 'dynamic-only');
    assert.equal(dynFailed.status, 'failed');
    assert.equal(dynFailed.error, 'spawn ENOENT');

    const toolsOnly = res.servers.find((s) => s.serverName === 'tools-srv');
    assert.equal(toolsOnly.status, 'online');
    assert.equal(toolsOnly.source, 'tools-only');
    assert.equal(toolsOnly.toolCount, 1);

    assert.equal(res.summary.total, 5);
    assert.equal(res.summary.online, 2);
    assert.equal(res.summary.idle, 1);
    assert.equal(res.summary.failed, 1);
    assert.equal(res.summary.disabled, 1);
    assert.equal(res.summary.totalTools, 3);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('collectInstructionsAndMemory counts global/project memories and readInstructionContent enforces strict whitelist', async () => {
  const tmp = makeTempDir('dcp-instr-');
  try {
    const dshHome = path.join(tmp, 'dsh');
    const cwd = path.join(tmp, 'MyProject');
    const otherProj = path.join(tmp, 'OtherProject');

    mkdirSync(path.join(dshHome, 'memory-vault', 'global'), { recursive: true });
    mkdirSync(path.join(dshHome, 'memory-vault', 'projects', 'proj-a'), { recursive: true });
    mkdirSync(path.join(dshHome, 'memory-vault', 'projects', 'proj-b'), { recursive: true });
    mkdirSync(path.join(dshHome, 'memory-vault', '.archive'), { recursive: true });
    mkdirSync(cwd, { recursive: true });

    writeFileSync(path.join(dshHome, 'AGENTS.md'), '# Global Rules\nTOKEN=sk-1234567890abcdef1234\n', 'utf8');
    writeFileSync(path.join(cwd, 'AGENTS.md'), '\uFEFF# Project Rules\nLine 2\n', 'utf8');
    writeFileSync(path.join(dshHome, 'memory-vault', 'global', 'MEMORY.md'), '# Index\n', 'utf8');
    writeFileSync(path.join(dshHome, 'memory-vault', 'global', 'fact-1.md'), 'fact 1', 'utf8');
    writeFileSync(path.join(dshHome, 'memory-vault', 'global', 'fact-2.md'), 'fact 2', 'utf8');
    writeFileSync(path.join(dshHome, 'memory-vault', '.archive', 'old.md'), 'old', 'utf8');

    writeFileSync(
      path.join(dshHome, 'memory-vault', 'projects', 'proj-a', 'project.json'),
      JSON.stringify({ path: cwd.toLowerCase(), name: 'MyProject' }),
      'utf8',
    );
    writeFileSync(path.join(dshHome, 'memory-vault', 'projects', 'proj-a', 'MEMORY.md'), '# Index\n', 'utf8');
    writeFileSync(path.join(dshHome, 'memory-vault', 'projects', 'proj-a', 'p1.md'), 'p1', 'utf8');

    writeFileSync(
      path.join(dshHome, 'memory-vault', 'projects', 'proj-b', 'project.json'),
      JSON.stringify({ path: otherProj, name: 'OtherProject' }),
      'utf8',
    );
    writeFileSync(path.join(dshHome, 'memory-vault', 'projects', 'proj-b', 'p2.md'), 'p2', 'utf8');
    writeFileSync(path.join(dshHome, 'memory-vault', 'projects', 'proj-b', 'p3.md'), 'p3', 'utf8');

    const res = await collectInstructionsAndMemory({ cwd, dshHome });
    assert.equal(res.instructions.length, 2);
    assert.equal(res.instructions[0].exists, true);
    assert.equal(res.instructions[0].preview.includes('sk-1234567890abcdef1234'), false);
    assert.match(res.instructions[0].preview, /\[REDACTED\]/);
    assert.equal(res.instructions[1].exists, true);
    assert.equal(res.instructions[1].lineCount, 2);

    assert.equal(res.memory.globalCount, 2);
    assert.equal(res.memory.projectTotalCount, 3);
    assert.equal(res.memory.totalCount, 5);
    assert.equal(res.memory.archivedCount, 1);
    assert.equal(res.memory.projects[0].name, 'MyProject');
    assert.equal(res.memory.projects[0].isCurrentWorkspace, true);

    const readGlobal = await readInstructionContent({ scope: 'global', dshHome });
    assert.ok(readGlobal);
    assert.equal(readGlobal.content.includes('sk-1234567890abcdef1234'), false);

    await assert.rejects(
      () => readInstructionContent({ scope: 'arbitrary', cwd, dshHome }),
      (err) => err.statusCode === 400 && err.code === 'INVALID_SCOPE',
    );

    // Symlink pointing AGENTS.md -> .env must be blocked if symlink creation is allowed on this OS.
    const symlinkProj = path.join(tmp, 'symlink-proj');
    mkdirSync(symlinkProj, { recursive: true });
    writeFileSync(path.join(symlinkProj, '.env'), 'SECRET=123', 'utf8');
    let symlinkCreated = false;
    try {
      symlinkSync(path.join(symlinkProj, '.env'), path.join(symlinkProj, 'AGENTS.md'));
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }
    if (symlinkCreated) {
      await assert.rejects(
        () => readInstructionContent({ scope: 'project', cwd: symlinkProj, dshHome }),
        (err) => err.statusCode === 403 && err.code === 'FORBIDDEN_TARGET',
      );
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('collectAgyBridgeStatus reports missing bridge switches and becomes healthy when both are enabled', async () => {
  const tmp = makeTempDir('dcp-bridge-');
  try {
    const notInstalled = await collectAgyBridgeStatus({ dshHome: tmp });
    assert.equal(notInstalled.installed, false);
    assert.equal(notInstalled.healthy, true);

    mkdirSync(path.join(tmp, 'profiles', 'desktop'), { recursive: true });
    writeFileSync(
      path.join(tmp, 'profiles', 'desktop', 'package.json'),
      JSON.stringify({ dependencies: { 'dsh-agy-link': '0.6.160' } }),
      'utf8',
    );
    const missing = await collectAgyBridgeStatus({ dshHome: tmp });
    assert.equal(missing.installed, true);
    assert.equal(missing.healthy, false);
    assert.equal(missing.issues.length, 2);

    mkdirSync(path.join(tmp, 'agy-link'), { recursive: true });
    writeFileSync(
      path.join(tmp, 'agy-link', 'runtime-overrides.json'),
      JSON.stringify({
        mcpBridge: true,
        mcpBridgeScope: 'host-only',
        mcpConfigScope: 'acp',
        mcpAlwaysLoadMaxBytes: 600,
        forwardSystemPrompt: true,
      }),
      'utf8',
    );
    const ok = await collectAgyBridgeStatus({ dshHome: tmp });
    assert.equal(ok.installed, true);
    assert.equal(ok.healthy, true);
    assert.equal(ok.mcpConfigScope, 'acp');
    assert.equal(ok.mcpBridgeScope, 'host-only');
    assert.equal(ok.mcpAlwaysLoadMaxBytes, 600);
    assert.equal(ok.issues.length, 0);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('extractToolDefinitions prefers dsh-tools 0.4 getAll(), falls back to visible(), then legacy definitions()/view()', () => {
  const modern = [{ name: 'mcp__matlab__eval', description: 'Evaluate' }];
  const legacy = [{ name: 'mcp__legacy__ping', description: 'Legacy' }];
  const visibleMap = new Map([['mcp__visible__go', { name: 'mcp__visible__go', description: 'Visible' }]]);

  // getAll() wins when both modern and legacy readers exist.
  assert.deepEqual(
    extractToolDefinitions({ getAll: () => modern, visible: () => visibleMap, definitions: () => legacy }).map((d) => d.name),
    ['mcp__matlab__eval'],
  );

  // visible() is used when getAll() throws or is absent.
  assert.deepEqual(
    extractToolDefinitions({ getAll: () => { throw new Error('no root'); }, visible: () => visibleMap }).map((d) => d.name),
    ['mcp__visible__go'],
  );
  assert.deepEqual(
    extractToolDefinitions({ visible: () => visibleMap }).map((d) => d.name),
    ['mcp__visible__go'],
  );

  // Empty modern readers fall through to legacy definitions() and view().
  assert.deepEqual(
    extractToolDefinitions({ getAll: () => [], visible: () => new Map(), definitions: () => legacy }).map((d) => d.name),
    ['mcp__legacy__ping'],
  );
  assert.deepEqual(
    extractToolDefinitions({
      view: () => ({ visible: new Map([['x', { name: 'mcp__view__x', description: 'View' }]]) }),
    }).map((d) => d.name),
    ['mcp__view__x'],
  );
  assert.deepEqual(extractToolDefinitions(null), []);
});

test('collectMcpServers reports live tool counts from getAll() and visible() on dsh-tools 0.4', async () => {
  const tmp = makeTempDir('dcp-mcp-live-');
  try {
    const patchPath = path.join(tmp, 'cordis.patch.yml');
    writeFileSync(patchPath, '- id: workspace-mcp\n  config:\n    servers: []\n', 'utf8');

    const makeCtx = (tools) => ({ get: (key) => (key === 'tools' ? tools : undefined) });

    const viaGetAll = await collectMcpServers({
      ctx: makeCtx({ getAll: () => [{ name: 'mcp__matlab__eval', description: 'Eval' }] }),
      patchPath,
    });
    const matlabGetAll = viaGetAll.servers.find((s) => s.serverName === 'matlab');
    assert.equal(matlabGetAll.status, 'online');
    assert.equal(matlabGetAll.toolCount, 1);
    assert.equal(viaGetAll.summary.totalTools, 1);

    const viaVisible = await collectMcpServers({
      ctx: makeCtx({
        getAll: () => { throw new Error('no root'); },
        visible: () => new Map([['mcp__matlab__plot', { name: 'mcp__matlab__plot', description: 'Plot' }]]),
      }),
      patchPath,
    });
    const matlabVisible = viaVisible.servers.find((s) => s.serverName === 'matlab');
    assert.equal(matlabVisible.status, 'online');
    assert.equal(matlabVisible.toolCount, 1);
    assert.equal(matlabVisible.tools[0].rawName, 'plot');
    assert.equal(viaVisible.summary.totalTools, 1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('collectMcpServers parses workspace-mcp nodes, project-local .dsh/mcp.json, and redacts workspace secrets', async () => {
  const tmp = makeTempDir('dcp-ws-mcp-');
  try {
    const patchPath = path.join(tmp, 'cordis.patch.yml');
    const cwd = path.join(tmp, 'Poly Bridge');
    mkdirSync(path.join(cwd, '.dsh'), { recursive: true });

    const patchYaml = `
- insert:
    - id: mcp-matlab
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: matlab
        command: 'matlab-mcp.exe'
- id: workspace-mcp
  config:
    servers:
      - serverName: pb-mcp
        workspaces:
          - 'D:\\Files\\Poly Bridge'
        transport: stdio
        command: 'D:\\anaconda3\\python.exe'
        args:
          - 'D:\\Files\\Poly Bridge\\mcp-server\\pb_mcp.py'
          - '--api-key=workspace-secret-value'
        env:
          WORKSPACE_TOKEN: 'workspace-env-secret'
        cwd: 'D:\\Files\\Poly Bridge'
        toolCallTimeoutMs: 120000
      - serverName: sts-mcp
        workspaces: ['D:\\Files\\Slay the Spire']
        transport: stdio
        command: 'python.exe'
        disabled: true
`;
    writeFileSync(patchPath, patchYaml, 'utf8');
    writeFileSync(
      path.join(cwd, '.dsh', 'mcp.json'),
      JSON.stringify({
        servers: [
          {
            serverName: 'local-demo',
            transport: 'stdio',
            command: 'node',
            args: ['demo.js', '--token=local-secret'],
            env: { LOCAL_SECRET: 'local-env-secret' },
            cwd,
          },
          { name: 'bad-entry' },
        ],
      }),
      'utf8',
    );

    const parsed = parseCordisWorkspaceMcpEntries(patchYaml);
    assert.deepEqual(parsed.map((e) => e.serverName), ['pb-mcp', 'sts-mcp']);
    assert.deepEqual(parsed[0].workspaces, ['D:\\Files\\Poly Bridge']);
    assert.deepEqual(parsed[1].workspaces, ['D:\\Files\\Slay the Spire']);
    assert.equal(parsed[0].scope, 'workspace');
    assert.equal(parsed[0].command, 'D:\\anaconda3\\python.exe');
    assert.deepEqual(parsed[0].args.slice(0, 1), ['D:\\Files\\Poly Bridge\\mcp-server\\pb_mcp.py']);
    assert.equal(parsed[0].toolCallTimeoutMs, 120000);

    const res = await collectMcpServers({ patchPath, cwd });
    const serialized = JSON.stringify(res);
    assert.equal(serialized.includes('workspace-secret-value'), false);
    assert.equal(serialized.includes('workspace-env-secret'), false);
    assert.equal(serialized.includes('local-secret'), false);
    assert.equal(serialized.includes('local-env-secret'), false);

    const pb = res.servers.find((s) => s.serverName === 'pb-mcp');
    assert.equal(pb.scope, 'workspace');
    assert.deepEqual(pb.workspaces, ['D:\\Files\\Poly Bridge']);
    assert.equal(pb.source, 'workspace-mcp');
    assert.equal(pb.transport, 'stdio');
    assert.equal(pb.cwd, 'D:\\Files\\Poly Bridge');
    assert.equal(pb.status, 'idle');
    assert.deepEqual(pb.envKeys, ['WORKSPACE_TOKEN']);
    assert.match(pb.commandSummary, /pb_mcp\.py/);
    assert.equal(pb.commandSummary.includes('workspace-secret-value'), false);

    const sts = res.servers.find((s) => s.serverName === 'sts-mcp');
    assert.equal(sts.status, 'disabled');
    assert.deepEqual(sts.workspaces, ['D:\\Files\\Slay the Spire']);

    const local = res.servers.find((s) => s.serverName === 'local-demo');
    assert.equal(local.scope, 'workspace');
    assert.equal(local.source, 'project-mcp-json');
    assert.deepEqual(local.workspaces, [cwd]);
    assert.equal(local.toolCount, 0);
    assert.deepEqual(local.envKeys, ['LOCAL_SECRET']);
    assert.equal(res.servers.some((s) => s.serverName === 'bad-entry'), false);
    assert.equal(res.summary.total, 4); // matlab, pb-mcp, sts-mcp, local-demo
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('collectInstructionsAndMemory reports memoryPluginActive from profile package.json or live memory_search tool', async () => {
  const tmp = makeTempDir('dcp-memory-plugin-');
  try {
    const dshHome = path.join(tmp, 'dsh');
    const profileDir = path.join(dshHome, 'profiles', 'desktop');
    mkdirSync(profileDir, { recursive: true });
    // A vault directory alone must not be mistaken for an active plugin.
    mkdirSync(path.join(dshHome, 'memory-vault', 'global'), { recursive: true });
    writeFileSync(path.join(dshHome, 'memory-vault', 'global', 'fact.md'), 'fact', 'utf8');

    const idle = await collectInstructionsAndMemory({ dshHome });
    assert.equal(idle.memoryPluginActive, false);
    assert.equal(idle.memoryPlugin.active, false);
    assert.equal(idle.memory.pluginActive, false);
    assert.equal(idle.memoryPlugin.memorySearchTool, false);
    assert.equal(idle.memory.totalCount, 1);

    // Profile package.json dependency and bundle signals.
    writeFileSync(
      path.join(profileDir, 'package.json'),
      JSON.stringify({
        dependencies: { 'dsh-memory-lite': 'link:C:/DSH_workplace/dsh-memory-plugin' },
        dsh: { profile: { bundles: ['dsh-memory-lite'] } },
      }),
      'utf8',
    );
    const mounted = await collectInstructionsAndMemory({ dshHome });
    assert.equal(mounted.memoryPluginActive, true);
    assert.equal(mounted.memoryPlugin.dependencyInProfile, true);
    assert.equal(mounted.memoryPlugin.bundleInProfile, true);
    assert.equal(mounted.memoryPlugin.memorySearchTool, false);
    assert.equal(mounted.memory.totalCount, 1);

    // Live tool signal works even without a profile package.json.
    const ctx = {
      get: (key) => (key === 'tools'
        ? { getAll: () => [{ name: 'memory_search' }, { name: 'read' }] }
        : undefined),
    };
    const withTool = await collectInstructionsAndMemory({ dshHome: path.join(tmp, 'empty-dsh'), ctx });
    assert.equal(withTool.memoryPluginActive, true);
    assert.equal(withTool.memoryPlugin.memorySearchTool, true);
    assert.equal(withTool.memoryPlugin.dependencyInProfile, false);
    assert.equal(withTool.memoryPlugin.bundleInProfile, false);
    assert.equal(withTool.warnings.length, 0);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
