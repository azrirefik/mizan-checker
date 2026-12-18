// Mizan service worker: makes the validator work fully offline after one visit.
// Bump CACHE when the precached file list changes. Data and pages also refresh
// in the background (stale-while-revalidate), so content updates still arrive.
const CACHE = 'mizan-v5';

const PRECACHE = [
  './',
  'index.html',
  'about.html',
  'methodology.html',
  'manifest.json',
  'quran-verses.min.json',
  'quran-surahs.min.json',
  'icon-128.png',
  'icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  // Delete only old Mizan caches, never the current one.
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function cachePut(req, res) {
  if (res && res.ok && res.type === 'basic') {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // fonts etc. go straight to the network

  // Page loads: network first so new versions show up, cached page when offline.
  // ignoreSearch so shared links like index.html?q=... still open offline.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => cachePut(req, res))
        .catch(() =>
          caches.match(req, { ignoreSearch: true })
            .then((r) => r || caches.match('index.html'))
        )
    );
    return;
  }

  // Data, icons, manifest: serve from cache at once, refresh in the background.
  e.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req).then((res) => cachePut(req, res));
      if (cached) {
        e.waitUntil(network.catch(() => {}));
        return cached;
      }
      return network;
    })
  );
});
