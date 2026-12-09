import { aes128CbcDecrypt } from '../../crypto/aes.js';
import { base64Decode, base64UrlDecodeToString } from '../../crypto/base64.js';
import { pbkdf2, type HmacSha1 } from '../../crypto/pbkdf2.js';
import { asNumber, asString, parseJsonObject } from '../shared.js';

const SAFE_STORAGE_PREFIX = 'cursor-safe-storage:v1:';
const IV = new Uint8Array(16).fill(0x20);
const encoder = new TextEncoder();

export function isEncryptedDesktopValue(value: string): boolean {
  return value.startsWith(SAFE_STORAGE_PREFIX);
}

/**
 * Decrypts a Cursor desktop value: Electron safeStorage on Linux (Chromium os_crypt "v11"):
 * AES-128-CBC, key = PBKDF2-SHA1(keyring password, "saltysalt", 1 iteration, 16 bytes), IV = 16 spaces.
 */
export function decryptDesktopValue(value: string, password: string, hmac: HmacSha1): string {
  const blob = base64Decode(value.slice(SAFE_STORAGE_PREFIX.length));
  const version = new TextDecoder().decode(blob.subarray(0, 3));
  if (version !== 'v11') throw new Error(`Unsupported Cursor safe storage version: ${version}`);
  const key = pbkdf2(hmac, encoder.encode(password), encoder.encode('saltysalt'), 1, 16);
  return new TextDecoder().decode(aes128CbcDecrypt(key, IV, blob.subarray(3)));
}

export interface JwtClaims {
  readonly userId: string;
  readonly expiresAt: Date | null;
}

/** Reads `sub` and `exp` without verifying the signature; the server verifies it. */
export function readJwtClaims(token: string): JwtClaims | null {
  const payload = token.split('.')[1];
  if (token.split('.').length !== 3 || payload === undefined) return null;
  try {
    const claims = parseJsonObject(base64UrlDecodeToString(payload), 'Cursor token');
    const userId = asString(claims['sub'])?.split('|').pop();
    if (!userId || !/^[A-Za-z0-9._-]+$/.test(userId)) return null;
    const exp = asNumber(claims['exp']);
    return { userId, expiresAt: exp === null ? null : new Date(exp * 1000) };
  } catch {
    return null;
  }
}

export function sessionCookie(token: string, claims: JwtClaims): string {
  return `WorkosCursorSessionToken=${claims.userId}%3A%3A${token}`;
}
