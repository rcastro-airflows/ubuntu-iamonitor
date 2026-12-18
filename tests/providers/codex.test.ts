import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CODEX_AUTH_PATH, CodexProvider } from '../../src/providers/codex/codex-provider.js';
import { FakeFiles, FakeHttp, testDeps } from './fakes.js';

const fixture = readFileSync(new URL('./fixtures/codex-usage.json', import.meta.url), 'utf8');
const now = new Date('2026-12-09T10:00:00Z');
const AUTH = JSON.stringify({ auth_mode: 'chatgpt', tokens: { access_token: 'tok-1', account_id: 'acct-1' } });

const provider = (http: FakeHttp, files = new FakeFiles({ [CODEX_AUTH_PATH]: AUTH })) =>
  new CodexProvider(testDeps({ http, files, clock: () => now }));

describe('CodexProvider', () => {
  it('reads the Codex login and sends the ChatGPT usage request', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: fixture }));
    const files = new FakeFiles({ [CODEX_AUTH_PATH]: AUTH });

    await provider(http, files).fetch();

    expect(files.paths).toEqual(['~/.codex/auth.json']);
    expect(http.requests).toEqual([
      {
        method: 'GET',
        url: 'https://chatgpt.com/backend-api/wham/usage',
        headers: {
          Authorization: 'Bearer tok-1',
          'ChatGPT-Account-Id': 'acct-1',
          Accept: 'application/json',
          'User-Agent': 'codex-cli',
        },
      },
    ]);
  });

  it('maps the primary and secondary windows with their reset times and the plan', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: fixture }));

    expect(await provider(http).fetch()).toEqual({
      provider: 'codex',
      status: 'ok',
      fetchedAt: now,
      plan: 'plus',
      windows: [
        { id: 'primary', label: 'Session (5h)', usedPercent: 42, resetsAt: new Date(1765278000 * 1000) },
        { id: 'secondary', label: 'Weekly', usedPercent: 7.5, resetsAt: new Date(1765360800 * 1000) },
      ],
    });
  });

  it('labels a 30-day window and skips a missing secondary window', async () => {
    const body = JSON.stringify({
      plan_type: 'free',
      rate_limit: {
        primary_window: { used_percent: 0, limit_window_seconds: 2592000, reset_at: 1800168642 },
        secondary_window: null,
      },
    });
    const snapshot = await provider(new FakeHttp(() => ({ status: 200, body }))).fetch();
    expect(snapshot.windows).toEqual([
      { id: 'primary', label: 'Usage (30d)', usedPercent: 0, resetsAt: new Date(1800168642 * 1000) },
    ]);
  });

  it('reports a missing Codex login', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: fixture }));
    await expect(provider(http, new FakeFiles({})).fetch()).rejects.toThrow(
      'Codex credentials not found. Log in with Codex first.',
    );
    expect(http.requests).toHaveLength(0);
  });

  it('asks to open Codex when the token is rejected', async () => {
    const http = new FakeHttp(() => ({ status: 401, body: '{}' }));
    await expect(provider(http).fetch()).rejects.toThrow('Codex token expired. Open Codex to refresh it.');
  });

  it('reports other HTTP errors with their status', async () => {
    const http = new FakeHttp(() => ({ status: 500, body: '' }));
    await expect(provider(http).fetch()).rejects.toThrow('Codex usage request failed: HTTP 500');
  });
});
