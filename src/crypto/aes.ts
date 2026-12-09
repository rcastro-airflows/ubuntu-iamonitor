/**
 * AES-128 decryption (FIPS-197) and CBC mode with PKCS7 padding, in pure TypeScript.
 * GJS has no native AES; doing it in-process keeps keys out of subprocess arguments.
 */

const SBOX = new Uint8Array(256);
const INV_SBOX = new Uint8Array(256);

function xtime(a: number): number {
  return ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;
}

function gfMul(a: number, b: number): number {
  let result = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) result ^= a;
    a = xtime(a);
    b >>= 1;
  }
  return result;
}

// Build the S-boxes from the field inverse and the affine transform instead of hard-coding tables.
(() => {
  for (let x = 0; x < 256; x++) {
    let inverse = 0;
    if (x !== 0) for (inverse = 1; gfMul(x, inverse) !== 1; inverse++);
    let s = inverse;
    for (let i = 1; i <= 4; i++) s ^= ((inverse << i) | (inverse >> (8 - i))) & 0xff;
    s ^= 0x63;
    SBOX[x] = s;
    INV_SBOX[s] = x;
  }
})();

function expandKey(key: Uint8Array): Uint8Array {
  if (key.length !== 16) throw new Error('AES-128 needs a 16-byte key');
  const words = new Uint8Array(176);
  words.set(key);
  let rcon = 1;
  for (let i = 16; i < 176; i += 4) {
    let t0 = words[i - 4]!, t1 = words[i - 3]!, t2 = words[i - 2]!, t3 = words[i - 1]!;
    if (i % 16 === 0) {
      [t0, t1, t2, t3] = [SBOX[t1]! ^ rcon, SBOX[t2]!, SBOX[t3]!, SBOX[t0]!];
      rcon = xtime(rcon);
    }
    words[i] = words[i - 16]! ^ t0;
    words[i + 1] = words[i - 15]! ^ t1;
    words[i + 2] = words[i - 14]! ^ t2;
    words[i + 3] = words[i - 13]! ^ t3;
  }
  return words;
}

function decryptWithSchedule(schedule: Uint8Array, input: Uint8Array): Uint8Array {
  const s = Uint8Array.from(input);
  const addRoundKey = (round: number) => {
    for (let i = 0; i < 16; i++) s[i]! ^= schedule[round * 16 + i]!;
  };
  const invShiftRowsSubBytes = () => {
    const t = Uint8Array.from(s);
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 4; row++) s[col * 4 + row] = INV_SBOX[t[((col - row + 4) % 4) * 4 + row]!]!;
    }
  };
  const invMixColumns = () => {
    for (let c = 0; c < 16; c += 4) {
      const [a0, a1, a2, a3] = [s[c]!, s[c + 1]!, s[c + 2]!, s[c + 3]!];
      s[c] = gfMul(a0, 14) ^ gfMul(a1, 11) ^ gfMul(a2, 13) ^ gfMul(a3, 9);
      s[c + 1] = gfMul(a0, 9) ^ gfMul(a1, 14) ^ gfMul(a2, 11) ^ gfMul(a3, 13);
      s[c + 2] = gfMul(a0, 13) ^ gfMul(a1, 9) ^ gfMul(a2, 14) ^ gfMul(a3, 11);
      s[c + 3] = gfMul(a0, 11) ^ gfMul(a1, 13) ^ gfMul(a2, 9) ^ gfMul(a3, 14);
    }
  };

  addRoundKey(10);
  for (let round = 9; round >= 1; round--) {
    invShiftRowsSubBytes();
    addRoundKey(round);
    invMixColumns();
  }
  invShiftRowsSubBytes();
  addRoundKey(0);
  return s;
}

export function aes128DecryptBlock(key: Uint8Array, block: Uint8Array): Uint8Array {
  return decryptWithSchedule(expandKey(key), block);
}

/** AES-128-CBC decryption followed by PKCS7 unpadding. */
export function aes128CbcDecrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  if (iv.length !== 16) throw new Error('AES-CBC needs a 16-byte IV');
  if (data.length === 0 || data.length % 16 !== 0) throw new Error('Ciphertext length must be a multiple of 16');
  const schedule = expandKey(key);
  const out = new Uint8Array(data.length);
  let previous = iv;
  for (let offset = 0; offset < data.length; offset += 16) {
    const block = data.subarray(offset, offset + 16);
    const plain = decryptWithSchedule(schedule, block);
    for (let i = 0; i < 16; i++) out[offset + i] = plain[i]! ^ previous[i]!;
    previous = block;
  }
  const pad = out[out.length - 1]!;
  if (pad < 1 || pad > 16 || out.subarray(out.length - pad).some((b) => b !== pad)) throw new Error('Invalid padding');
  return out.subarray(0, out.length - pad);
}
