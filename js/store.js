// store.js — the only module that touches localStorage, and the only one that
// ever holds plaintext. Plaintext lives in `state` and nowhere else; lock()
// drops it along with the derived key.

import { deriveKey, encryptJSON, decryptJSON, randomBytes, toBase64, fromBase64, KDF_ALG, BadPassphrase } from './crypto.js';
import { emptyState, migrateState, SCHEMA_VERSION } from './logic.js';

const VAULT_KEY = 'bh.vault';
const META_KEY = 'bh.meta';

export const IDLE_LOCK_MS = 3 * 60 * 1000;

let key = null;      // CryptoKey, non-extractable
let state = null;    // decrypted plaintext — memory only
let idleTimer = null;
const lockListeners = new Set();

/* ------------------------------------------------------------------ meta */
// bh.meta is deliberately not secret: salt, iteration count, schema version,
// last export date. None of it helps an attacker who doesn't have the passphrase.

export function readMeta() {
  try {
    return JSON.parse(localStorage.getItem(META_KEY)) || null;
  } catch {
    return null;
  }
}

function writeMeta(meta) {
  localStorage.setItem(META_KEY, JSON.stringify(meta));
}

export function hasVault() {
  return !!localStorage.getItem(VAULT_KEY) && !!readMeta();
}

export function isUnlocked() {
  return !!key && !!state;
}

/* ---------------------------------------------------------------- setup */

export async function setup(passphrase, iterations) {
  const salt = randomBytes(16);
  key = await deriveKey(passphrase, salt, iterations);
  state = emptyState();
  writeMeta({
    kdf: KDF_ALG,
    salt: toBase64(salt),
    iters: iterations,
    schemaVersion: SCHEMA_VERSION,
    lastExportAt: null,
  });
  await save();
  armIdleTimer();
  return state;
}

export async function unlock(passphrase) {
  const meta = readMeta();
  const blob = localStorage.getItem(VAULT_KEY);
  if (!meta || !blob) throw new Error('No vault on this device.');
  const k = await deriveKey(passphrase, fromBase64(meta.salt), meta.iters);
  const { iv, ct } = JSON.parse(blob);
  state = await decryptJSON(k, iv, ct); // throws BadPassphrase on a wrong key
  key = k;
  migrateState(state);
  armIdleTimer();
  return state;
}

export function lock() {
  key = null;
  state = null;
  clearTimeout(idleTimer);
  idleTimer = null;
  for (const cb of lockListeners) cb();
}

export function onLock(cb) {
  lockListeners.add(cb);
  return () => lockListeners.delete(cb);
}

export function getState() {
  if (!state) throw new Error('Locked.');
  return state;
}

export async function save() {
  if (!key || !state) throw new Error('Locked.');
  const blob = await encryptJSON(key, state);
  localStorage.setItem(VAULT_KEY, JSON.stringify(blob));
}

/** Re-derives from a new passphrase and rewrites the vault under the new key. */
export async function changePassphrase(newPassphrase, iterations) {
  if (!state) throw new Error('Locked.');
  const salt = randomBytes(16);
  const k = await deriveKey(newPassphrase, salt, iterations);
  const blob = await encryptJSON(k, state);
  localStorage.setItem(VAULT_KEY, JSON.stringify(blob));
  const meta = readMeta() || {};
  writeMeta({ ...meta, kdf: KDF_ALG, salt: toBase64(salt), iters: iterations, schemaVersion: SCHEMA_VERSION });
  key = k;
}

export async function replaceState(next) {
  state = migrateState(next);
  await save();
}

export function markExported(iso) {
  if (state) state.lastExportAt = iso;
  const meta = readMeta() || {};
  writeMeta({ ...meta, lastExportAt: iso });
}

export function lastExportAt() {
  if (state && state.lastExportAt) return state.lastExportAt;
  const meta = readMeta();
  return meta ? meta.lastExportAt : null;
}

export function destroyEverything() {
  localStorage.removeItem(VAULT_KEY);
  localStorage.removeItem(META_KEY);
  lock();
}

/* ------------------------------------------------------------- auto-lock */

function armIdleTimer() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (isUnlocked()) lock();
  }, IDLE_LOCK_MS);
}

/** Any real interaction pushes the idle deadline back. */
export function touch() {
  if (isUnlocked()) armIdleTimer();
}

/**
 * Locking on hide is the whole point: the realistic threat is someone holding
 * this phone while it is already unlocked.
 */
export function installAutoLock() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') lock();
  });
  window.addEventListener('pagehide', () => lock());
  for (const ev of ['pointerdown', 'keydown', 'input']) {
    window.addEventListener(ev, touch, { passive: true });
  }
}

export { BadPassphrase };
