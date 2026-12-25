// The only module that uses localStorage or holds decrypted cards. lock() drops
// both the cards and the key.

import { deriveKey, encryptJSON, decryptJSON, randomBytes, toBase64, fromBase64, KDF_ALG } from './crypto.js';
import { emptyState, migrateState, SCHEMA_VERSION } from './logic.js';

const VAULT_KEY = 'bh.vault';
const META_KEY = 'bh.meta';

const IDLE_LOCK_MS = 3 * 60 * 1000;

let key = null; // { aes, salt, iters }: the AES key, and what it was derived with
let retiredKey = null; // the key before the last passphrase change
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

async function makeKey(passphrase, salt, iters) {
  return { aes: await deriveKey(passphrase, fromBase64(salt), iters), salt, iters };
}

/** The salt goes in with the cards, so one write changes both and they can't get out of step. */
async function encryptState({ aes, salt, iters }) {
  return JSON.stringify({ ...await encryptJSON(aes, state), salt, iters });
}

export function hasVault() {
  return !!localStorage.getItem(VAULT_KEY) && !!readMeta();
}

export function isUnlocked() {
  return !!key && !!state;
}

export async function setup(passphrase, iterations) {
  key = await makeKey(passphrase, toBase64(randomBytes(16)), iterations);
  state = emptyState();
  writeMeta({
    kdf: KDF_ALG,
    salt: key.salt,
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
  // Vaults saved by older versions have their salt and iteration count only in the meta.
  const { iv, ct, salt = meta.salt, iters = meta.iters } = JSON.parse(blob);
  const vaultKey = await makeKey(passphrase, salt, iters);
  return { vaultKey, vaultState: await decryptJSON(vaultKey.aes, iv, ct) };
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
  const saveKey = key;
  const vault = await encryptState(saveKey);
  // If the passphrase changed meanwhile, changePassphrase has saved this too, with the new key.
  if (saveKey !== retiredKey) localStorage.setItem(VAULT_KEY, vault);
}

/** If the app locks before this finishes, it throws and the old passphrase still works. */
export async function changePassphrase(newPassphrase, iterations) {
  const oldKey = key;
  const stopIfLocked = () => {
    if (key !== oldKey) throw new Error('The app locked first.');
  };

  await save(); // an older version's vault needs its salt beside it before the meta changes
  const newKey = await makeKey(newPassphrase, toBase64(randomBytes(16)), iterations);
  stopIfLocked();
  const vault = await encryptState(newKey);
  stopIfLocked();

  // Older versions of the app read the salt from the meta, so keep it right there too. The vault
  // goes last: until it's written, the old one still opens.
  writeMeta({ ...readMeta(), kdf: KDF_ALG, salt: newKey.salt, iters: iterations, schemaVersion: SCHEMA_VERSION });
  localStorage.setItem(VAULT_KEY, vault);
  key = newKey;
  retiredKey = oldKey;
  await save(); // anything that changed while the vault was being encrypted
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
