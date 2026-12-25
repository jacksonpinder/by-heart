// The only module that uses localStorage or holds decrypted cards. lock() drops
// both the cards and the key.

import { deriveKey, encryptJSON, decryptJSON, randomBytes, toBase64, fromBase64, KDF_ALG } from './crypto.js';
import { emptyState, migrateState, SCHEMA_VERSION } from './logic.js';

const VAULT_KEY = 'bh.vault';
const META_KEY = 'bh.meta';

const IDLE_LOCK_MS = 3 * 60 * 1000;

let key = null;
let state = null; // decrypted, in memory only
let idleTimer = null;
const lockListeners = new Set();

// Not secret: the salt, iteration count, schema version and last export date.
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

/** Throws BadPassphrase if this isn't the passphrase for the cards on this device. */
export async function openVault(passphrase) {
  const meta = readMeta();
  const blob = localStorage.getItem(VAULT_KEY);
  if (!meta || !blob) throw new Error('No vault on this device.');
  const vaultKey = await deriveKey(passphrase, fromBase64(meta.salt), meta.iters);
  const { iv, ct } = JSON.parse(blob);
  return { vaultKey, vaultState: await decryptJSON(vaultKey, iv, ct) };
}

export async function unlock(passphrase) {
  const { vaultKey, vaultState } = await openVault(passphrase);
  state = vaultState;
  key = vaultKey;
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

function armIdleTimer() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (isUnlocked()) lock();
  }, IDLE_LOCK_MS);
}

function touch() {
  if (isUnlocked()) armIdleTimer();
}

/** Locks when the page is hidden, so handing over the phone doesn't hand over the cards. */
export function installAutoLock() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') lock();
  });
  window.addEventListener('pagehide', () => lock());
  for (const ev of ['pointerdown', 'keydown', 'input']) {
    window.addEventListener(ev, touch, { passive: true });
  }
}
