// Caches the app's own files so it opens offline. Cards are in localStorage, which a
// service worker can't read.
//
// Bump CACHE whenever a file in SHELL changes, or people keep getting the old one.

const CACHE = 'byheart-shell-v6';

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

const APP_PAGES = ['./', './index.html'].map((page) => new URL(page, self.location).pathname);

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

  if (e.request.mode === 'navigate' && APP_PAGES.includes(url.pathname)) {
    e.respondWith(caches.match('./index.html').then((r) => r || fetch(e.request)));
    return;
  }

  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
