// Argon2id would be stronger than PBKDF2, but browsers don't have it built in, so it
// would mean shipping a WASM library. 600,000 is OWASP's minimum for PBKDF2-HMAC-SHA256:
// https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html

import { WORDS } from './wordlist.js';

export const MIN_ITERATIONS = 600000;
const MAX_ITERATIONS = 2000000; // so a fast desktop can't pick a count that makes an old phone crawl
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

/** Times PBKDF2 on this device and picks a count that makes unlocking take about targetMs. */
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

export async function encryptJSON(key, obj) {
  const iv = randomBytes(12); // AES-GCM breaks if an IV is ever reused with the same key
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)) };
}

export class BadPassphrase extends Error {
  constructor() {
    super('That passphrase does not open this vault.');
    this.name = 'BadPassphrase';
  }
}

/** Throws BadPassphrase for a wrong key or a changed file, because the GCM tag check fails. */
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
  return JSON.parse(dec.decode(plain));
}

/** Rejection sampling, because a plain modulo would favor some words when the list isn't a power of two. */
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

/** Rough advice for people who choose their own passphrase. */
export function strengthNote(pass) {
  const len = pass.length;
  const classes =
    (/[a-z]/.test(pass) ? 1 : 0) + (/[A-Z]/.test(pass) ? 1 : 0) +
    (/[0-9]/.test(pass) ? 1 : 0) + (/[^a-z0-9]/i.test(pass) ? 1 : 0);
  const wordCount = pass.trim().split(/\s+/).filter(Boolean).length;
  if (len < 12) return 'Short. Use at least four words or twelve characters.';
  if (wordCount >= 4 || (len >= 16 && classes >= 3)) return 'Long enough. Write it down somewhere physical.';
  return 'Workable, but longer is better. Length beats symbols.';
}
