/* HashPrice Studio — service worker de la PWA (rutas relativas: sirve en subcarpeta) */
'use strict';

const CACHE = 'hps-v4';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './calc.js',
  './platform-web.js',
  './static-mode.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()).catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isData = url.pathname.includes('/snapshot/') || url.pathname.endsWith('status.json') ||
    url.pathname.startsWith('/hi-api/') || url.pathname.endsWith('/market') || url.pathname.includes('/listing-check');
  if (isData) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || new Response(JSON.stringify({ ok: false, error: 'sin conexión' }), { headers: { 'content-type': 'application/json' } })))
    );
    return;
  }

  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
