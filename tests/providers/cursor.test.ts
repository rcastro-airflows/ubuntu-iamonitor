import { createCipheriv, pbkdf2Sync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CursorDesktopStore } from '../../src/ports/cursor-desktop-store.js';
import { CURSOR_CLI_AUTH_PATH, CursorProvider } from '../../src/providers/cursor/cursor-provider.js';
import { FakeFiles, FakeHttp, testDeps } from './fakes.js';

const fixture = readFileSync(new URL('./fixtures/cursor-usage-summary.json', import.meta.url), 'utf8');
const now = new Date('2026-12-09T10:00:00Z');

const b64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const jwt = (sub: string, expSeconds: number) => `${b64url({ alg: 'HS256' })}.${b64url({ sub, exp: expSeconds })}.sig`;
const inOneDay = now.getTime() / 1000 + 86400;

function encryptForDesktop(token: string, password: string): string {
  const key = pbkdf2Sync(password, 'saltysalt', 1, 16, 'sha1');
  const cipher = createCipheriv('aes-128-cbc', key, Buffer.alloc(16, 0x20));
  const blob = Buffer.concat([Buffer.from('v11'), cipher.update(token, 'utf8'), cipher.final()]);
  return `cursor-safe-storage:v1:${blob.toString('base64')}`;
}

const desktop = (value: string | null, password: string | null): CursorDesktopStore => ({
  readAccessToken: async () => value,
  readKeyringPassword: async () => password,
});

function provider(http: FakeHttp, store: CursorDesktopStore, files: FakeFiles = new FakeFiles({})) {
  return new CursorProvider(testDeps({ http, files, clock: () => now, cursorDesktop: store }));
}

const okHttp = () => new FakeHttp(() => ({ status: 200, body: fixture }));

describe('CursorProvider', () => {
  it('decrypts the desktop app token and sends it as the session cookie', async () => {
    const token = jwt('google-oauth2|user_42', inOneDay);
    const http = okHttp();
    await provider(http, desktop(encryptForDesktop(token, 'keyring-pw'), 'keyring-pw')).fetch();
    expect(http.requests).toEqual([
      {
        method: 'GET',
        url: 'https://cursor.com/api/usage-summary',
        headers: { Accept: 'application/json', Cookie: `WorkosCursorSessionToken=user_42%3A%3A${token}` },
      },
    ]);
  });

  it('maps the billing cycle usage to total, auto, API and on-demand windows', async () => {
    const token = jwt('auth0|abc', inOneDay);
    const snapshot = await provider(okHttp(), desktop(token, null)).fetch();
    const resetsAt = new Date('2026-12-01T00:00:00.000Z');
    expect(snapshot).toEqual({
      provider: 'cursor',
      status: 'ok',
      fetchedAt: now,
      plan: 'Pro+',
      windows: [
        { id: 'total', label: 'Included usage', usedPercent: 42.5, resetsAt, detail: '$70.00 / $70.00 + $250.00 bonus', primary: true },
        { id: 'auto', label: 'Auto model', usedPercent: 40, resetsAt },
        { id: 'api', label: 'Named models', usedPercent: 100, resetsAt },
        { id: 'on-demand', label: 'On-demand', usedPercent: 25, resetsAt, detail: '$2.50 / $10.00' },
      ],
    });
  });

  it('falls back to the cursor-agent CLI token when the desktop token cannot be decrypted', async () => {
    const cliToken = jwt('github|cli_7', inOneDay);
    const http = okHttp();
    const files = new FakeFiles({ [CURSOR_CLI_AUTH_PATH]: JSON.stringify({ accessToken: cliToken, refreshToken: 'r' }) });
    await provider(http, desktop(encryptForDesktop('x.y.z', 'right'), 'wrong'), files).fetch();
    expect(http.requests[0]?.headers?.['Cookie']).toBe(`WorkosCursorSessionToken=cli_7%3A%3A${cliToken}`);
    expect(files.paths).toEqual(['~/.config/cursor/auth.json']);
  });

  it('skips an expired desktop token and uses the CLI token', async () => {
    const cliToken = jwt('github|cli_7', inOneDay);
    const http = okHttp();
    const files = new FakeFiles({ [CURSOR_CLI_AUTH_PATH]: JSON.stringify({ accessToken: cliToken }) });
    await provider(http, desktop(jwt('auth0|old', now.getTime() / 1000 + 30), null), files).fetch();
    expect(http.requests[0]?.headers?.['Cookie']).toContain('cli_7%3A%3A');
  });

  it('rejects with a login hint when no usable token exists', async () => {
    const http = okHttp();
    await expect(provider(http, desktop(null, null)).fetch()).rejects.toThrow(
      'Cursor credentials not found. Log in to the Cursor app or run `cursor-agent login`.',
    );
    expect(http.requests).toHaveLength(0);
  });

  it('reports HTTP errors with their status', async () => {
    const http = new FakeHttp(() => ({ status: 401, body: '' }));
    await expect(provider(http, desktop(jwt('auth0|abc', inOneDay), null)).fetch()).rejects.toThrow(
      'Cursor usage request failed: HTTP 401',
    );
  });
});
