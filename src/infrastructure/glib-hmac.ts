import GLib from 'gi://GLib';
import type { HmacSha1 } from '../crypto/pbkdf2.js';

/** HMAC-SHA1 through GLib. */
export const glibHmacSha1: HmacSha1 = (key, data) => {
  const hex = GLib.compute_hmac_for_bytes(GLib.ChecksumType.SHA1, new GLib.Bytes(key), new GLib.Bytes(data));
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
};
