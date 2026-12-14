/* public/sw.js */
// CAMBIA ESTE NOMBRE PARA FORZAR LA ACTUALIZACIÓN EN LOS MÓVILES
const CACHE_NAME = 'rail-app-cache-v13.4.5';

// Solo recursos locales (nunca URLs externas para evitar fallos de install en iOS Safari)
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './login.html',
  './admin.html',
  './css/styles.css',
  './css/admin.css'
];

// 1. Instalación: skipWaiting inmediato y precaché resiliente (no falla si un recurso da error)
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        ASSETS_TO_CACHE.map((url) =>
          fetch(url, { cache: 'no-store' })
            .then((res) => (res && res.ok ? cache.put(url, res) : null))
            .catch(() => null)
        )
      )
    )
  );
});

// 2. Activación: borrar todas las cachés antiguas y reclamar clientes al instante
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keyList) =>
        Promise.all(
          keyList.map((key) => {
            if (key !== CACHE_NAME) {
              console.log('[SW] Borrando caché antigua:', key);
              return caches.delete(key);
            }
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

// Permitir activación inmediata bajo demanda
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// 3. Estrategia: Network-First real (cache: 'no-store' para romper la caché HTTP de iOS Safari)
// Nunca intercepta peticiones externas ni version.json.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/version.json') || url.pathname === '/version.json') return;

  e.respondWith(
    fetch(e.request, { cache: 'no-store' })
      .then((res) => res)
      .catch(() => caches.match(e.request).then((r) => r || Response.error()))
  );
});
