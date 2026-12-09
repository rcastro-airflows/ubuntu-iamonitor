import { describe, expect, it } from 'vitest';
import { refreshAll } from '../../src/application/refresh.js';
import type { UsageProvider } from '../../src/ports/usage-provider.js';

const now = new Date('2026-12-09T10:00:00Z');
const clock = () => now;

const provider = (id: UsageProvider['id'], fetch: UsageProvider['fetch']): UsageProvider => ({ id, fetch });

describe('refreshAll', () => {
  it('returns snapshots in provider order', async () => {
    const result = await refreshAll(
      [
        provider('claude', async () => ({ provider: 'claude', status: 'ok', fetchedAt: now, windows: [] })),
        provider('cursor', async () => ({ provider: 'cursor', status: 'ok', fetchedAt: now, windows: [] })),
      ],
      { timeoutMs: 1000, clock },
    );
    expect(result.map((s) => [s.provider, s.status])).toEqual([
      ['claude', 'ok'],
      ['cursor', 'ok'],
    ]);
  });

  it('turns a rejected provider into an error snapshot and keeps the others', async () => {
    const result = await refreshAll(
      [
        provider('claude', async () => {
          throw new Error('HTTP 401');
        }),
        provider('zai', async () => ({ provider: 'zai', status: 'ok', fetchedAt: now, windows: [] })),
      ],
      { timeoutMs: 1000, clock },
    );
    expect(result[0]).toEqual({ provider: 'claude', status: 'error', fetchedAt: now, message: 'HTTP 401' });
    expect(result[1]?.status).toBe('ok');
  });

  it('times out a slow provider without waiting for it', async () => {
    const started = Date.now();
    const result = await refreshAll(
      [provider('antigravity', () => new Promise(() => undefined))],
      { timeoutMs: 50, clock },
    );
    expect(Date.now() - started).toBeLessThan(1000);
    expect(result[0]).toEqual({
      provider: 'antigravity',
      status: 'error',
      fetchedAt: now,
      message: 'Timed out after 50 ms',
    });
  });
});
