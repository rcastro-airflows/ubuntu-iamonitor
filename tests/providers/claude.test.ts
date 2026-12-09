import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLAUDE_CREDENTIALS_PATH, ClaudeProvider } from '../../src/providers/claude/claude-provider.js';
import { FakeFiles, FakeHttp } from './fakes.js';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const now = new Date('2026-12-09T10:00:00Z');
const noSecrets = { lookup: async () => null, store: async () => undefined, clear: async () => undefined };
const credentials = (expiresAt: number) =>
  JSON.stringify({ claudeAiOauth: { accessToken: 'tok-123', expiresAt, subscriptionType: 'max' } });

const provider = (http: FakeHttp, files: FakeFiles) => new ClaudeProvider({ http, files, clock: () => now, secrets: noSecrets });

describe('ClaudeProvider', () => {
  it('reads the Claude Code token and sends the OAuth usage request', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: fixture('claude-usage-limits.json') }));
    const files = new FakeFiles({ [CLAUDE_CREDENTIALS_PATH]: credentials(now.getTime() + 3600_000) });

    await provider(http, files).fetch();

    expect(files.paths).toEqual(['~/.claude/.credentials.json']);
    expect(http.requests).toEqual([
      {
        method: 'GET',
        url: 'https://api.anthropic.com/api/oauth/usage',
        headers: {
          Authorization: 'Bearer tok-123',
          Accept: 'application/json',
          'anthropic-beta': 'oauth-2025-04-20',
          'User-Agent': 'claude-code/2.1.0',
        },
      },
    ]);
  });

  it('maps the limits array to session, weekly and per-model windows', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: fixture('claude-usage-limits.json') }));
    const files = new FakeFiles({ [CLAUDE_CREDENTIALS_PATH]: credentials(now.getTime() + 3600_000) });

    const snapshot = await provider(http, files).fetch();

    expect(snapshot).toEqual({
      provider: 'claude',
      status: 'ok',
      fetchedAt: now,
      plan: 'max',
      windows: [
        { id: 'session', label: 'Session (5h)', usedPercent: 5.5, resetsAt: new Date('2026-12-09T11:20:00.501Z') },
        { id: 'weekly_all', label: 'Weekly', usedPercent: 5.9, resetsAt: new Date('2026-12-14T20:00:00.501Z') },
        { id: 'weekly_scoped:Fable', label: 'Weekly · Fable', usedPercent: 0, resetsAt: new Date('2026-12-14T20:00:00Z') },
      ],
    });
  });

  it('falls back to the named windows when the limits array is absent', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: fixture('claude-usage-legacy.json') }));
    const files = new FakeFiles({ [CLAUDE_CREDENTIALS_PATH]: credentials(now.getTime() + 3600_000) });

    const snapshot = await provider(http, files).fetch();

    expect(snapshot.status === 'ok' && snapshot.windows).toEqual([
      { id: 'five_hour', label: 'Session (5h)', usedPercent: 12.5, resetsAt: new Date('2025-12-25T12:00:00Z') },
      { id: 'seven_day', label: 'Weekly', usedPercent: 30, resetsAt: new Date('2025-12-31T00:00:00Z') },
      { id: 'seven_day_sonnet', label: 'Weekly · Sonnet', usedPercent: 4, resetsAt: null },
    ]);
  });

  it('rejects with a clear message when Claude Code is not logged in', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: '{}' }));
    await expect(provider(http, new FakeFiles({})).fetch()).rejects.toThrow(
      'Claude Code credentials not found. Log in with `claude` first.',
    );
    expect(http.requests).toHaveLength(0);
  });

  it('does not call the API with an expired token', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: '{}' }));
    const files = new FakeFiles({ [CLAUDE_CREDENTIALS_PATH]: credentials(now.getTime() - 1) });
    await expect(provider(http, files).fetch()).rejects.toThrow(
      'Claude token expired. Run any `claude` command to refresh it.',
    );
    expect(http.requests).toHaveLength(0);
  });

  it('reports HTTP errors with their status', async () => {
    const http = new FakeHttp(() => ({ status: 401, body: '{"error":"invalid"}' }));
    const files = new FakeFiles({ [CLAUDE_CREDENTIALS_PATH]: credentials(now.getTime() + 3600_000) });
    await expect(provider(http, files).fetch()).rejects.toThrow('Claude usage request failed: HTTP 401');
  });
});
