import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { apply, BASE_PATH, isAllowedOrigin } from '../lib/index.js';

function startTestServer(ctx, options) {
  let registered = null;
  const mockCtx = {
    ...ctx,
    get(key) {
      if (key === 'webServer') {
        return {
          register(route) {
            registered = route;
            return () => {
              registered = null;
            };
          },
        };
      }
      return ctx?.get?.(key);
    },
    effect(fn) {
      return fn();
    },
  };

  apply(mockCtx, options);
  assert.ok(registered);
  assert.equal(registered.kind, 'prefix');
  assert.equal(registered.path, BASE_PATH);

  const server = http.createServer((req, res) => registered.handler(req, res));
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('isAllowedOrigin strictly permits loopback and dsh-app://app and rejects external or null origins', () => {
  assert.equal(isAllowedOrigin(undefined), true);
  assert.equal(isAllowedOrigin('http://127.0.0.1:3000'), true);
  assert.equal(isAllowedOrigin('http://localhost:8080'), true);
  assert.equal(isAllowedOrigin('https://[::1]:8443'), true);
  assert.equal(isAllowedOrigin('dsh-app://app'), true);

  assert.equal(isAllowedOrigin('null'), false);
  assert.equal(isAllowedOrigin(''), false);
  assert.equal(isAllowedOrigin('https://evil.example'), false);
  assert.equal(isAllowedOrigin('http://192.168.1.50:3000'), false);
  assert.equal(isAllowedOrigin('http://localhost.evil.com'), false);
  assert.equal(isAllowedOrigin('http://user:pass@127.0.0.1:3000'), false);
});

test('web-route enforces origin guard, method guard, path traversal guard, and 200/404 contracts', async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'dcp-web-'));
  const dshHome = path.join(tmp, 'dsh');
  const agentsHome = path.join(tmp, 'agents');
  const cwd = path.join(tmp, 'proj');
  mkdirSync(path.join(dshHome, 'skills', 'demo-skill'), { recursive: true });
  mkdirSync(path.join(dshHome, 'memory-vault', 'global'), { recursive: true });
  mkdirSync(cwd, { recursive: true });

  writeFileSync(
    path.join(dshHome, 'skills', 'demo-skill', 'SKILL.md'),
    '---\nname: demo-skill\ndescription: Demo\n---\nSkill content here',
    'utf8',
  );
  writeFileSync(path.join(dshHome, 'AGENTS.md'), '# Global Agents\nRule 1', 'utf8');
  writeFileSync(path.join(cwd, 'AGENTS.md'), '# Project Agents\nRule P1', 'utf8');

  const ctx = {
    get(key) {
      if (key === 'workspaceRegistry') {
        return {
          list() {
            return [{ id: 'ws-1', title: 'TestProj', path: cwd }];
          },
        };
      }
      return undefined;
    },
  };

  const srv = await startTestServer(ctx, { dshHome, agentsHome, defaultCwd: cwd });

  try {
    // 1. Non-loopback Origin -> 403
    const evilOrigin = await fetch(`${srv.baseUrl}${BASE_PATH}/snapshot`, {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(evilOrigin.status, 403);
    assert.equal(evilOrigin.headers.get('cache-control'), 'no-store');

    const nullOrigin = await fetch(`${srv.baseUrl}${BASE_PATH}/snapshot`, {
      headers: { Origin: 'null' },
    });
    assert.equal(nullOrigin.status, 403);

    const crossSite = await fetch(`${srv.baseUrl}${BASE_PATH}/snapshot`, {
      headers: { 'Sec-Fetch-Site': 'cross-site' },
    });
    assert.equal(crossSite.status, 403);

    // 2. Allowed Origin -> 200
    const okSnapshot = await fetch(`${srv.baseUrl}${BASE_PATH}/snapshot`, {
      headers: { Origin: 'http://127.0.0.1:5173' },
    });
    assert.equal(okSnapshot.status, 200);
    assert.equal(okSnapshot.headers.get('cache-control'), 'no-store');
    const snapJson = await okSnapshot.json();
    assert.equal(snapJson.cwd, cwd);
    assert.equal(snapJson.workspaces.length, 1);
    assert.equal(snapJson.skills.items[0].name, 'demo-skill');
    assert.equal(snapJson.instructions.length, 2);

    const okAppOrigin = await fetch(`${srv.baseUrl}${BASE_PATH}/snapshot`, {
      headers: { Origin: 'dsh-app://app' },
    });
    assert.equal(okAppOrigin.status, 200);

    // 3. Disallowed HTTP method -> 405
    const postRes = await fetch(`${srv.baseUrl}${BASE_PATH}/snapshot`, {
      method: 'POST',
      headers: { Origin: 'http://localhost:3000' },
    });
    assert.equal(postRes.status, 405);
    assert.equal(postRes.headers.get('allow'), 'GET, HEAD');

    // 4. Skill endpoint: 200 / 404 / traversal 403
    const skillOk = await fetch(`${srv.baseUrl}${BASE_PATH}/skill/demo-skill`);
    assert.equal(skillOk.status, 200);
    const skillBody = await skillOk.json();
    assert.match(skillBody.content, /Skill content here/);

    const skillMissing = await fetch(`${srv.baseUrl}${BASE_PATH}/skill/non-existent`);
    assert.equal(skillMissing.status, 404);

    const skillTraversal = await fetch(`${srv.baseUrl}${BASE_PATH}/skill/%2e%2e%2fAGENTS.md`);
    assert.equal(skillTraversal.status, 403);

    // 5. Instruction endpoint: 200 / 400 / 403 / 404
    const instrGlobal = await fetch(`${srv.baseUrl}${BASE_PATH}/instruction?scope=global`);
    assert.equal(instrGlobal.status, 200);
    const instrJson = await instrGlobal.json();
    assert.match(instrJson.content, /Global Agents/);

    const instrProject = await fetch(`${srv.baseUrl}${BASE_PATH}/instruction?scope=project`);
    assert.equal(instrProject.status, 200);
    assert.match((await instrProject.json()).content, /Project Agents/);

    const instrBadScope = await fetch(`${srv.baseUrl}${BASE_PATH}/instruction?scope=secret`);
    assert.equal(instrBadScope.status, 400);

    const instrEnv = await fetch(`${srv.baseUrl}${BASE_PATH}/instruction?scope=project&cwd=${encodeURIComponent(path.join(cwd, '.env'))}`);
    assert.equal(instrEnv.status, 403);

    const instrTraversalCwd = await fetch(`${srv.baseUrl}${BASE_PATH}/instruction?scope=project&cwd=${encodeURIComponent(cwd + '/..')}`);
    assert.equal(instrTraversalCwd.status, 403);

    const instrMissingDir = path.join(tmp, 'empty-workspace');
    mkdirSync(instrMissingDir, { recursive: true });
    const instrNotFound = await fetch(`${srv.baseUrl}${BASE_PATH}/instruction?scope=project&cwd=${encodeURIComponent(instrMissingDir)}`);
    assert.equal(instrNotFound.status, 404);

    // 6. Unknown subroute -> 404
    const unknownRoute = await fetch(`${srv.baseUrl}${BASE_PATH}/other`);
    assert.equal(unknownRoute.status, 404);
  } finally {
    await srv.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});
