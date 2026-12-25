// Only run in Node. In a browser these would overwrite the cards saved there.
import { describe, eq, throws } from './tests.js';
import { BadPassphrase } from '../js/crypto.js';

const saved = new Map();
globalThis.localStorage = {
  getItem: (name) => saved.get(name) ?? null,
  setItem: (name, value) => { saved.set(name, value); },
  removeItem: (name) => { saved.delete(name); },
};

export async function runStoreTests() {
  const store = await import('../js/store.js');
  describe('store');

  await store.setup('right passphrase', 1000); // low count: tests, not production
  store.getState().cards.push({ id: 'a' });
  await store.save();

  eq('the right passphrase opens the vault', (await store.openVault('right passphrase')).vaultState.cards.length, 1);
  await throws('a mistyped passphrase is refused', () => store.openVault('right passphrsae'), (e) => e instanceof BadPassphrase);
  eq('checking a passphrase does not lock the app', store.isUnlocked(), true);

  store.lock();
  eq('locking drops the cards', store.isUnlocked(), false);
  await throws('a mistyped passphrase does not unlock', () => store.unlock('right passphrsae'), (e) => e instanceof BadPassphrase);
  eq('the app is still locked after that', store.isUnlocked(), false);
  await store.unlock('right passphrase');
  eq('the right passphrase unlocks it', store.getState().cards, [{ id: 'a', priority: 1, learnStep: null }]);
  store.lock();
}
