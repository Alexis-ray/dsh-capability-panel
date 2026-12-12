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
  parseCordisPatchMcpEntries,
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
