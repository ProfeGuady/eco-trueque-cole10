const CACHE_NAME = 'donanonimo-v2';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './app.html',
  './styles.css',
  './db.js',
  './app.js',
  './manifest.json',
  './admin.html',
  './admin.js',
  './adminDb.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  // Solo se manejan los archivos propios de la app. Las consultas a Supabase
  // (otro dominio) pasan directo y nunca se guardan en el caché.
  if (new URL(event.request.url).origin !== self.location.origin) return;

  // Primero la red (así siempre se ve la versión nueva) y, sin internet, el caché.
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseClone));
        }
        return networkResponse;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => cached || caches.match('./index.html'))
      )
  );
});
