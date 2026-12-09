/** HMAC primitive supplied by the platform: GLib in GNOME Shell, node:crypto in tests. */
export type HmacSha1 = (key: Uint8Array, data: Uint8Array) => Uint8Array;

/** PBKDF2 (RFC 8018) over an injected HMAC. */
export function pbkdf2(hmac: HmacSha1, password: Uint8Array, salt: Uint8Array, iterations: number, length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let blockIndex = 1, offset = 0; offset < length; blockIndex++) {
    const saltBlock = new Uint8Array(salt.length + 4);
    saltBlock.set(salt);
    new DataView(saltBlock.buffer).setUint32(salt.length, blockIndex);
    let u = hmac(password, saltBlock);
    const t = Uint8Array.from(u);
    for (let i = 1; i < iterations; i++) {
      u = hmac(password, u);
      for (let j = 0; j < t.length; j++) t[j]! ^= u[j]!;
    }
    const take = Math.min(t.length, length - offset);
    out.set(t.subarray(0, take), offset);
    offset += take;
  }
  return out;
}
