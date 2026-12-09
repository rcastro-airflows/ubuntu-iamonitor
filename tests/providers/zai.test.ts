import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SecretStore } from '../../src/ports/secret-store.js';
import { ZaiProvider } from '../../src/providers/zai/zai-provider.js';
import { FakeHttp, testDeps } from './fakes.js';

const fixture = readFileSync(new URL('./fixtures/zai-quota.json', import.meta.url), 'utf8');
const now = new Date('2026-12-09T10:00:00Z');

const secrets = (key: string | null): SecretStore => ({
  lookup: async () => key,
  store: async () => undefined,
  clear: async () => undefined,
});

const provider = (http: FakeHttp, key: string | null) =>
  new ZaiProvider(testDeps({ http, clock: () => now, secrets: secrets(key) }));

describe('ZaiProvider', () => {
  it('sends the quota request with the stored API key', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: fixture }));
    await provider(http, 'key-1').fetch();
    expect(http.requests).toEqual([
      {
        method: 'GET',
        url: 'https://api.z.ai/api/monitor/usage/quota/limit',
        headers: { Authorization: 'Bearer key-1', Accept: 'application/json' },
      },
    ]);
  });

  it('maps limits to labelled windows with absolute detail', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: fixture }));
    expect(await provider(http, 'key-1').fetch()).toEqual({
      provider: 'zai',
      status: 'ok',
      fetchedAt: now,
      plan: 'GLM Coding Pro',
      windows: [
        {
          id: 'TOKENS_LIMIT:3:5',
          label: 'Tokens (5h)',
          usedPercent: 42,
          resetsAt: new Date(1765281600000),
          detail: '420,000 / 1,000,000',
        },
        {
          id: 'TIME_LIMIT:6:1',
          label: 'MCP calls (1w)',
          usedPercent: 10,
          resetsAt: new Date(1765756800000),
          detail: '400 / 4,000',
        },
        { id: 'TOKENS_LIMIT:9:1', label: 'Tokens', usedPercent: 3, resetsAt: null },
      ],
    });
  });

  it('labels unit 5 as a monthly window, as observed live on the Lite plan', async () => {
    const live = JSON.stringify({
      code: 200,
      success: true,
      data: {
        level: 'lite',
        limits: [
          { type: 'TIME_LIMIT', unit: 5, number: 1, usage: 100, currentValue: 0, remaining: 100, percentage: 0, nextResetTime: 1798027397999 },
          { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 0 },
        ],
      },
    });
    const snapshot = await provider(new FakeHttp(() => ({ status: 200, body: live })), 'key-1').fetch();
    expect(snapshot).toEqual({
      provider: 'zai',
      status: 'ok',
      fetchedAt: now,
      plan: 'lite',
      windows: [
        { id: 'TIME_LIMIT:5:1', label: 'MCP calls (1mo)', usedPercent: 0, resetsAt: new Date(1798027397999), detail: '0 / 100' },
        { id: 'TOKENS_LIMIT:3:5', label: 'Tokens (5h)', usedPercent: 0, resetsAt: null },
      ],
    });
  });

  it('asks for an API key when none is stored', async () => {
    const http = new FakeHttp(() => ({ status: 200, body: fixture }));
    await expect(provider(http, null).fetch()).rejects.toThrow('z.ai API key missing. Add it in Settings.');
    expect(http.requests).toHaveLength(0);
  });

  it('reports API errors from the envelope and from HTTP', async () => {
    const envelope = new FakeHttp(() => ({ status: 200, body: '{"success":false,"code":1001,"msg":"Invalid token"}' }));
    await expect(provider(envelope, 'bad').fetch()).rejects.toThrow('z.ai quota request failed: Invalid token');

    const http = new FakeHttp(() => ({ status: 401, body: '' }));
    await expect(provider(http, 'bad').fetch()).rejects.toThrow('z.ai quota request failed: HTTP 401');
  });
});
