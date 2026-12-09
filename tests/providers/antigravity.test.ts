import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CommandRunner } from '../../src/ports/command-runner.js';
import { AntigravityProvider } from '../../src/providers/antigravity/antigravity-provider.js';
import { findLanguageServers } from '../../src/providers/antigravity/discovery.js';
import { FakeFiles, FakeHttp, testDeps } from './fakes.js';

const fixture = readFileSync(new URL('./fixtures/antigravity-user-status.json', import.meta.url), 'utf8');
const now = new Date('2026-12-09T10:00:00Z');

const SS_OUTPUT = [
  'LISTEN 0 4096 127.0.0.1:37919 0.0.0.0:* users:(("language_server",pid=200,fd=21))',
  'LISTEN 0 4096 127.0.0.1:46229 0.0.0.0:* users:(("language_server",pid=200,fd=22))',
  'LISTEN 0 4096 127.0.0.1:5000 0.0.0.0:* users:(("language_server",pid=300,fd=9))',
  'LISTEN 0 4096 0.0.0.0:22 0.0.0.0:* users:(("sshd",pid=1,fd=3))',
].join('\n');

const cmdline = (...args: string[]) => args.join('\0') + '\0';
const PROC = {
  '/proc/200/cmdline': cmdline('/usr/share/antigravity/bin/language_server_linux_x64', '--csrf_token', 'csrf-1', '--app_data_dir', 'antigravity'),
  '/proc/300/cmdline': cmdline('/opt/windsurf/language_server_linux_x64', '--csrf_token', 'other', '--app_data_dir', 'windsurf'),
};

const commands = (stdout: string): CommandRunner => ({ run: async () => stdout });

describe('findLanguageServers', () => {
  it('keeps Antigravity language servers with their CSRF token and listening ports', async () => {
    expect(await findLanguageServers(commands(SS_OUTPUT), new FakeFiles(PROC))).toEqual([
      { pid: 200, csrfToken: 'csrf-1', ports: [37919, 46229] },
    ]);
  });
});

describe('AntigravityProvider', () => {
  const provider = (http: FakeHttp, ss = SS_OUTPUT) =>
    new AntigravityProvider(testDeps({ http, files: new FakeFiles(PROC), commands: commands(ss), clock: () => now }));

  it('tries each port over HTTP until GetUserStatus answers', async () => {
    const http = new FakeHttp((req) => (req.url.includes(':37919/') ? { status: 400, body: '' } : { status: 200, body: fixture }));
    await provider(http).fetch();
    expect(http.requests.map((r) => r.url)).toEqual([
      'http://127.0.0.1:37919/exa.language_server_pb.LanguageServerService/GetUserStatus',
      'http://127.0.0.1:46229/exa.language_server_pb.LanguageServerService/GetUserStatus',
    ]);
    expect(http.requests[1]).toEqual({
      method: 'POST',
      url: 'http://127.0.0.1:46229/exa.language_server_pb.LanguageServerService/GetUserStatus',
      headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'X-Codeium-Csrf-Token': 'csrf-1' },
      body: '{"metadata":{"ideName":"antigravity","extensionName":"antigravity","ideVersion":"unknown","locale":"en"}}',
    });
  });

  it('maps per-model quota info; a missing remaining fraction means exhausted', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: fixture }));
    expect(await provider(http).fetch()).toEqual({
      provider: 'antigravity',
      status: 'ok',
      fetchedAt: now,
      plan: 'Google AI Pro',
      windows: [
        { id: 'MODEL_A', label: 'Gemini 3 Pro', usedPercent: 25, resetsAt: new Date('2026-12-09T15:00:00Z') },
        { id: 'MODEL_B', label: 'Claude Sonnet 5.5', usedPercent: 100, resetsAt: new Date('2026-12-10T00:00:00Z') },
      ],
    });
  });

  it('moves on from a port that never answers within the per-port timeout', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: fixture }));
    const hanging = { send: (req: Parameters<FakeHttp['send']>[0]) =>
      req.url.includes(':37919/') ? new Promise<never>(() => undefined) : http.send(req) };
    const started = Date.now();
    const snapshot = await new AntigravityProvider(
      testDeps({ http: hanging, files: new FakeFiles(PROC), commands: commands(SS_OUTPUT), clock: () => now }),
      { portTimeoutMs: 50 },
    ).fetch();
    expect(snapshot.status).toBe('ok');
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('reports when Antigravity is not running', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: fixture }));
    await expect(provider(http, '').fetch()).rejects.toThrow('Antigravity is not running. Open it to read quotas.');
  });

  it('reports when no port answers', async () => {
    const http = new FakeHttp(() => ({ status: 404, body: '' }));
    await expect(provider(http).fetch()).rejects.toThrow('Antigravity language server did not answer');
  });
});
