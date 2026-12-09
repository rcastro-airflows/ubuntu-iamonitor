import { createCipheriv, createHmac, pbkdf2Sync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { aes128CbcDecrypt, aes128DecryptBlock } from '../../src/crypto/aes.js';
import { base64Decode, base64UrlDecodeToString } from '../../src/crypto/base64.js';
import { pbkdf2 } from '../../src/crypto/pbkdf2.js';

const hex = (s: string) => Uint8Array.from(Buffer.from(s, 'hex'));
const hmacSha1 = (key: Uint8Array, data: Uint8Array) => Uint8Array.from(createHmac('sha1', key).update(data).digest());

describe('aes128', () => {
  it('decrypts the FIPS-197 appendix C.1 block', () => {
    const plain = aes128DecryptBlock(hex('000102030405060708090a0b0c0d0e0f'), hex('69c4e0d86a7b0430d8cdb78070b4c55a'));
    expect(Buffer.from(plain).toString('hex')).toBe('00112233445566778899aabbccddeeff');
  });

  it('decrypts CBC with PKCS7 padding like node:crypto encrypts it', () => {
    const key = hex('2b7e151628aed2a6abf7158809cf4f3c');
    const iv = new Uint8Array(16).fill(0x20);
    const message = 'header.payload-with-more-than-one-block.signature';
    const cipher = createCipheriv('aes-128-cbc', key, iv);
    const encrypted = Buffer.concat([cipher.update(message, 'utf8'), cipher.final()]);
    expect(new TextDecoder().decode(aes128CbcDecrypt(key, iv, encrypted))).toBe(message);
  });

  it('rejects a wrong key through the padding check', () => {
    const iv = new Uint8Array(16).fill(0x20);
    const cipher = createCipheriv('aes-128-cbc', hex('2b7e151628aed2a6abf7158809cf4f3c'), iv);
    const encrypted = Buffer.concat([cipher.update('secret', 'utf8'), cipher.final()]);
    expect(() => aes128CbcDecrypt(hex('000102030405060708090a0b0c0d0e0f'), iv, encrypted)).toThrow('Invalid padding');
  });
});

describe('pbkdf2', () => {
  it('matches node:crypto for one and many iterations', () => {
    for (const iterations of [1, 1003]) {
      const expected = pbkdf2Sync('peanuts', 'saltysalt', iterations, 16, 'sha1');
      const actual = pbkdf2(hmacSha1, new TextEncoder().encode('peanuts'), new TextEncoder().encode('saltysalt'), iterations, 16);
      expect(Buffer.from(actual).toString('hex')).toBe(expected.toString('hex'));
    }
  });
});

describe('base64', () => {
  it('decodes standard and url-safe base64 without padding', () => {
    expect(Buffer.from(base64Decode('aGVsbG8gd29ybGQ=')).toString()).toBe('hello world');
    expect(base64UrlDecodeToString('eyJzdWIiOiJhfGIifQ')).toBe('{"sub":"a|b"}');
  });
});
