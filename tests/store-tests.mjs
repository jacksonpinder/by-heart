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

  const saving = store.save();
  store.lock();
  await saving;
  eq('locking during a save keeps the cards', await opensWith('right passphrase'), 1);

  describe('changing the passphrase');
  for (const [at, calls] of [['the first save', 1], ['reading the passphrase', 2], ['deriving the key', 3], ['encrypting', 4]]) {
    await store.unlock('right passphrase');
    const undo = afterCryptoCall(calls, store.lock);
    await throws(`locking during ${at} stops the change`, () => store.changePassphrase('new passphrase', 1000), (e) => e.message === 'The app locked first.');
    undo();
    eq(`the old passphrase still opens the cards after that (${at})`, await opensWith('right passphrase'), 1);
  }

  await store.unlock('right passphrase');
  let restore = afterCryptoCall(3, () => { store.lock(); return store.unlock('right passphrase'); });
  await throws('locking and unlocking again stops it too', () => store.changePassphrase('new passphrase', 1000));
  restore();
  eq('and the old passphrase still works', await opensWith('right passphrase'), 1);

  const { setItem } = localStorage;
  localStorage.setItem = (name, value) => {
    if (name === 'bh.vault' && JSON.parse(value).salt !== JSON.parse(saved.get(name)).salt) throw new Error('Storage is full.');
    setItem(name, value);
  };
  await throws('a failed write is reported', () => store.changePassphrase('new passphrase', 1000), (e) => e.message === 'Storage is full.');
  localStorage.setItem = setItem;
  eq('and the old passphrase still works after it', await opensWith('right passphrase'), 1);

  // Start from a vault saved by an older version, with the salt only in the meta.
  const { iv, ct, salt, iters } = JSON.parse(saved.get('bh.vault'));
  saved.set('bh.vault', JSON.stringify({ iv, ct }));
  saved.set('bh.meta', JSON.stringify({ ...store.readMeta(), salt, iters }));
  store.lock();
  await store.unlock('right passphrase');
  eq("an older version's vault opens", store.getState().cards.length, 1);

  // The page can close after any write, so what's saved has to open at each one.
  const afterEachWrite = [];
  localStorage.setItem = (name, value) => {
    setItem(name, value);
    afterEachWrite.push(new Map(saved));
  };
  // Add a card just before the change is written. Its save starts with the old key and ends after.
  let lateSave;
  restore = afterCryptoCall(4, () => {
    store.getState().cards.push({ id: 'b' });
    lateSave = store.save();
  });
  await store.changePassphrase('new passphrase', 1000);
  await lateSave;
  restore();
  localStorage.setItem = setItem;

  eq('the new passphrase opens the cards, with one added meanwhile', await opensWith('new passphrase'), 2);
  eq('the old one no longer does', await opensWith('right passphrase'), 0);
  const done = new Map(saved);
  const opened = [];
  for (const snapshot of afterEachWrite) {
    saved.clear();
    for (const [name, value] of snapshot) saved.set(name, value);
    opened.push(await opensWith('right passphrase') ? 'old' : await opensWith('new passphrase') ? 'new' : 'neither');
  }
  eq('whichever write the page closes after, the old passphrase works until the new one does', opened, ['old', 'old', 'new', 'new']);
  for (const [name, value] of done) saved.set(name, value);

  store.lock();
  await store.unlock('new passphrase');
  await store.save();
  eq('saving after the change uses the new passphrase', await opensWith('new passphrase'), 2);
  store.lock();

  /** How many cards a passphrase opens, or 0 if it's refused. */
  async function opensWith(passphrase) {
    try {
      return (await store.openVault(passphrase)).vaultState.cards.length;
    } catch (e) {
      if (e instanceof BadPassphrase) return 0;
      throw e;
    }
  }
}

/** Runs `action` once, when the app's nth crypto call from now finishes. Returns a function that undoes it. */
function afterCryptoCall(n, action) {
  const names = ['encrypt', 'importKey', 'deriveKey'];
  let calls = 0;
  for (const name of names) {
    const real = SubtleCrypto.prototype[name];
    crypto.subtle[name] = async (...args) => {
      calls += 1;
      const mine = calls === n;
      const result = await real.apply(crypto.subtle, args);
      if (mine) await action();
      return result;
    };
  }
  return () => { for (const name of names) delete crypto.subtle[name]; };
}
