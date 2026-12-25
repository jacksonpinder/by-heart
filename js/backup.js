import { deriveKey, encryptJSON, decryptJSON, randomBytes, toBase64, fromBase64, MIN_ITERATIONS, KDF_ALG } from './crypto.js';
import { SCHEMA_VERSION } from './logic.js';

const BACKUP_VERSION = 1;

/** The file carries its own salt and iteration count, so it still opens if the app's change. */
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

/** When each card was last reviewed. Practice doesn't count, because it doesn't change the card. */
function lastReviews(attempts) {
  const latest = new Map();
  for (const a of attempts) {
    if (!a.optional && a.ts > (latest.get(a.cardId) || '')) latest.set(a.cardId, a.ts);
  }
  return latest;
}

/**
 * Keeps every attempt. When both have a card, keeps the copy reviewed last, or the one on
 * this device if neither is newer.
 */
export function mergeStates(current, incoming) {
  const currentReviews = lastReviews(current.attempts);
  const incomingReviews = lastReviews(incoming.attempts);
  const byId = new Map();
  for (const c of current.cards) byId.set(c.id, c);
  for (const c of incoming.cards) {
    const newer = (incomingReviews.get(c.id) || '') > (currentReviews.get(c.id) || '');
    if (!byId.has(c.id) || newer) byId.set(c.id, c);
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
