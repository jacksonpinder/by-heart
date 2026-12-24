// app.js — bootstrap. Registers the shell cache, asks for persistent storage,
// arms auto-lock, and hands off to the router.

import { initUI, route } from './ui.js';
import { installAutoLock } from './store.js';

// Persistence is cheap to ask for and Safari grants it heuristically. It is not
// a guarantee, which is why the export routine exists — see README.
async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
  } catch { /* nothing to do about it either way */ }
}

async function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('sw.js', { scope: './' });
  } catch { /* the app still runs, it just won't launch offline */ }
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
