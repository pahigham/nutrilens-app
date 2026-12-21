const CACHE_NAME = 'nutrilens-shell-v24';
const CDN_CACHE_NAME = 'nutrilens-cdn-v1';

const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './icons/icon.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/constants.js',
  './js/utils.js',
  './js/nutrition.js',
  './js/foods.js',
  './js/db.js',
  './js/backup.js',
  './js/media.js',
  './js/gemini.js',
  './js/charts.js',
  './js/demoData.js',
  './js/app.js',
  './js/views/logMealView.js',
  './js/views/todayView.js',
  './js/views/trendsView.js',
  './js/views/alertsView.js',
  './js/views/settingsView.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        SHELL_ASSETS.map((asset) =>
          fetch(new Request(asset, { cache: 'reload' }))
            .then((res) => (res && res.ok ? cache.put(asset, res) : null))
            .catch(() => null)
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== CDN_CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept Gemini or GitHub API calls
  if (
    url.hostname === 'generativelanguage.googleapis.com' ||
    url.hostname === 'api.github.com'
  ) {
    return;
  }

  // Network-first with cache fallback for Chart.js CDN
  if (url.hostname === 'cdn.jsdelivr.net') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CDN_CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Same-origin static shell: network-first (bypassing stale HTTP cache) with offline cache fallback
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
  }
});
