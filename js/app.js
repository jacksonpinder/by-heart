import { initUI, route } from './ui.js';
import { installAutoLock } from './store.js';

// The browser decides whether to grant this, and storage can still be cleared.
// Backups are the real protection.
async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
  } catch (e) {
    console.warn('Could not ask for persistent storage:', e);
  }
}

async function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('sw.js', { scope: './' });
  } catch (e) {
    console.warn("By Heart won't open offline:", e);
  }
}

function boot() {
  initUI();
  installAutoLock();
  route();
  requestPersistence();
  registerWorker();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') requestPersistence();
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
