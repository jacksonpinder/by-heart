// sw.js — app shell only.
//
// This worker never caches user data. There is no user data on the network:
// everything personal lives encrypted in localStorage, which a service worker
// cannot reach. The only job here is making the app launch with the plane in
// airplane mode.
//
// Bump CACHE when any shell file changes.

const CACHE = 'byheart-shell-v4';

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/ui.js',
  './js/logic.js',
  './js/store.js',
  './js/crypto.js',
  './js/backup.js',
  './js/wordlist.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Navigations always resolve to the cached shell, so a cold offline launch works.
  if (e.request.mode === 'navigate') {
    e.respondWith(caches.match('./index.html').then((r) => r || fetch(e.request)));
    return;
  }

  // Cache-first, and nothing is ever added at runtime. The shell was precached
  // on install; anything outside it is not this app's business.
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
