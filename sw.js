const CACHE_NAME = 'katha-shell-v31';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './fonts/Bhujmandir-Hari.ttf',
  './fonts/Bhujmandir-Hari-B.ttf',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

// Weak / "connected but no data" network: wait at most this long, then use the cached app.
const NETWORK_TIMEOUT_MS = 2500;
// After one slow response, serve from cache immediately for a while (rest of app start-up).
const SLOW_NETWORK_WINDOW_MS = 20000;
let slowNetworkUntil = 0;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

async function matchCached(request) {
  const cache = await caches.open(CACHE_NAME);
  const hit =
    (await cache.match(request)) || (await cache.match(request, { ignoreSearch: true }));
  if (hit) return hit;
  // Any page navigation (start_url, #topic links, ?source=pwa ...) → the app shell
  if (request.mode === 'navigate') {
    return (await cache.match('./index.html')) || (await cache.match('./'));
  }
  return undefined;
}

function updateCache(request, response) {
  if (response && response.ok) {
    const copy = response.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
  }
  return response;
}

// Network-first with a short timeout: fresh code when the network is good,
// instant offline start when there is no / very weak network.
async function networkFirstWithTimeout(event) {
  const { request } = event;
  const network = fetch(request, { cache: 'no-cache' }).then((res) => updateCache(request, res));
  // keep the network request alive so the cache still gets updated in the background
  event.waitUntil(network.catch(() => {}));

  if (Date.now() < slowNetworkUntil) {
    const cached = await matchCached(request);
    if (cached) return cached;
  }

  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), NETWORK_TIMEOUT_MS);
  });

  try {
    const winner = await Promise.race([network, timeout]);
    clearTimeout(timer);
    if (winner !== 'timeout' && winner) return winner;
    slowNetworkUntil = Date.now() + SLOW_NETWORK_WINDOW_MS;
  } catch {
    clearTimeout(timer);
  }

  const cached = await matchCached(request);
  if (cached) return cached;
  return network; // nothing cached yet (first ever visit) → keep waiting for the network
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Only cache same-origin app shell assets; let Firebase Auth/Firestore APIs go direct to network
  if (url.origin !== self.location.origin) return;

  const isCodeAsset =
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    /\.(html|js|css|webmanifest)$/i.test(url.pathname);

  if (isCodeAsset) {
    event.respondWith(networkFirstWithTimeout(event));
    return;
  }

  // Cache-First for static assets (fonts, icons)
  event.respondWith(
    matchCached(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((res) => updateCache(request, res));
    })
  );
});
