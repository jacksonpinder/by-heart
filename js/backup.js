// backup.js — export/import envelope and merge. No DOM.

import { deriveKey, encryptJSON, decryptJSON, randomBytes, toBase64, fromBase64, MIN_ITERATIONS, KDF_ALG, BadPassphrase } from './crypto.js';
import { SCHEMA_VERSION } from './logic.js';

export const BACKUP_VERSION = 1;

/**
 * A backup carries its own salt and iteration count, so it stays openable even
 * if the app's local KDF parameters change later.
 */
export async function buildBackup(state, passphrase, iterations = MIN_ITERATIONS) {
  const salt = randomBytes(16);
  const key = await deriveKey(passphrase, salt, iterations);
  const { iv, ct } = await encryptJSON(key, state);
  return {
    v: BACKUP_VERSION,
    kdf: { alg: KDF_ALG, iters: iterations, salt: toBase64(salt) },
    iv,
    ct,
  };
}

export function backupFilename(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `byheart-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`;
}

export async function parseBackup(fileObj, passphrase) {
  if (!fileObj || typeof fileObj !== 'object' || !fileObj.kdf || !fileObj.iv || !fileObj.ct) {
    throw new Error('This file is not a By Heart backup.');
  }
  if (fileObj.kdf.alg !== KDF_ALG) throw new Error(`Unsupported key derivation: ${fileObj.kdf.alg}.`);
  const key = await deriveKey(passphrase, fromBase64(fileObj.kdf.salt), fileObj.kdf.iters);
  const state = await decryptJSON(key, fileObj.iv, fileObj.ct);
  if (state.schemaVersion > SCHEMA_VERSION) {
    throw new Error('This backup was written by a newer version of the app.');
  }
  return state;
}

/**
 * Merge: the newer dueDate wins per card id, attempts are unioned.
 * Everything else on the winning card comes with it, so an edit made on the
 * device that reviewed most recently is the one that survives.
 */
export function mergeStates(current, incoming) {
  const byId = new Map();
  for (const c of current.cards) byId.set(c.id, c);
  for (const c of incoming.cards) {
    const mine = byId.get(c.id);
    if (!mine) byId.set(c.id, c);
    else if (c.dueDate > mine.dueDate) byId.set(c.id, c);
  }

  const seen = new Set();
  const attempts = [];
  for (const a of [...current.attempts, ...incoming.attempts]) {
    const k = `${a.cardId}|${a.ts}`;
    if (seen.has(k)) continue;
    seen.add(k);
    attempts.push(a);
  }
  attempts.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));

  const lastExportAt = [current.lastExportAt, incoming.lastExportAt].filter(Boolean).sort().pop() || null;

  return {
    schemaVersion: SCHEMA_VERSION,
    cards: [...byId.values()],
    attempts,
    lastExportAt,
    sessionCap: current.sessionCap ?? incoming.sessionCap ?? 15,
  };
}

export { BadPassphrase };
