// crypto.js — Web Crypto only. No DOM.
//
// Deliberately not implemented here: Argon2id. It is memory-hard and would be a
// real upgrade over PBKDF2, but every route to it in a browser is a WASM blob —
// i.e. a runtime dependency, which the brief rules out. PBKDF2-HMAC-SHA256 at
// 600k+ iterations is native, and is the current OWASP floor. See README.

import { WORDS, BITS_PER_WORD } from './wordlist.js';

export const MIN_ITERATIONS = 600000;
const MAX_ITERATIONS = 2000000; // sanity ceiling: a fast desktop shouldn't set a count that makes an old phone crawl
export const KDF_ALG = 'PBKDF2-SHA256';

const enc = new TextEncoder();
const dec = new TextDecoder();

export function randomBytes(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return a;
}

export function toBase64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromBase64(b64) {
  const s = atob(b64);
  const a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a;
}

async function importPassphrase(passphrase) {
  return crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey', 'deriveBits']);
}

/** Derives a non-extractable AES-GCM key. The key object can never be read back out. */
export async function deriveKey(passphrase, saltBytes, iterations) {
  const base = await importPassphrase(passphrase);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Time PBKDF2 on this device and pick a count that lands unlock near targetMs.
 * The wait is the feature; the floor is what makes it worth waiting for.
 */
export async function benchmarkIterations(targetMs = 400, floor = MIN_ITERATIONS) {
  const probe = 200000;
  const base = await importPassphrase('benchmark');
  const salt = randomBytes(16);
  const t0 = performance.now();
  await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: probe, hash: 'SHA-256' }, base, 256);
  const elapsed = Math.max(1, performance.now() - t0);
  const scaled = Math.round((probe * targetMs) / elapsed / 50000) * 50000;
  return Math.min(MAX_ITERATIONS, Math.max(floor, scaled));
}

/** Fresh 96-bit IV on every single call. Never reused, never derived. */
export async function encryptJSON(key, obj) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)) };
}

export class BadPassphrase extends Error {
  constructor() {
    super('That passphrase does not open this vault.');
    this.name = 'BadPassphrase';
  }
}

/** A wrong key fails the GCM tag check and throws — it never returns garbage. */
export async function decryptJSON(key, ivB64, ctB64) {
  let plain;
  try {
    plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(ivB64) },
      key,
      fromBase64(ctB64)
    );
  } catch {
    throw new BadPassphrase();
  }
  try {
    return JSON.parse(dec.decode(plain));
  } catch {
    throw new BadPassphrase();
  }
}

/* ------------------------------------------------------------ passphrase */

/** Uniform selection via rejection sampling — modulo bias is free to avoid. */
function pickWord() {
  const n = WORDS.length;
  const limit = Math.floor(0x100000000 / n) * n;
  const a = new Uint32Array(1);
  let v;
  do {
    crypto.getRandomValues(a);
    v = a[0];
  } while (v >= limit);
  return WORDS[v % n];
}

export function generatePassphrase(words = 5) {
  return Array.from({ length: words }, pickWord).join(' ');
}

export function passphraseBits(words = 5) {
  return Math.round(words * BITS_PER_WORD);
}

/** Rough guidance only, shown next to a user-chosen passphrase. */
export function strengthNote(pass) {
  const len = pass.length;
  const classes =
    (/[a-z]/.test(pass) ? 1 : 0) + (/[A-Z]/.test(pass) ? 1 : 0) +
    (/[0-9]/.test(pass) ? 1 : 0) + (/[^a-z0-9]/i.test(pass) ? 1 : 0);
  const wordCount = pass.trim().split(/\s+/).filter(Boolean).length;
  if (len < 12) return { level: 'weak', text: 'Short. Use at least four words or twelve characters.' };
  if (wordCount >= 4 || (len >= 16 && classes >= 3)) return { level: 'ok', text: 'Long enough. Write it down somewhere physical.' };
  return { level: 'thin', text: 'Workable, but longer is better. Length beats symbols.' };
}
