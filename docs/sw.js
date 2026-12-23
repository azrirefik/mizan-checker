// Mizan service worker: makes the validator work fully offline after one visit.
// Bump CACHE when the precached file list changes. Data and pages also refresh
// in the background (stale-while-revalidate), so content updates still arrive.
const CACHE = 'mizan-v8';

// The hadith collections are large. mizan-hadith.js checks each file against the
// hash in its manifest, and only then keeps it here. The address of a file holds
// its hash, so new data never mixes with old. This worker leaves the cache alone.
const HADITH_CACHE = 'mizan-hadith-v1';

const PRECACHE = [
  './',
  'index.html',
  'hadith.html',
  // npm run build:browser writes this number, and the same one in hadith.html
  'mizan-hadith.js?v=6f72754fae82',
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
  // Delete only old Mizan caches, never the current ones.
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mizan-') && k !== CACHE && k !== HADITH_CACHE).map((k) => caches.delete(k))))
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

  if (url.pathname.includes('/hadith-data/')) return; // mizan-hadith.js keeps its own checked copy

  // Page loads: network first so new versions show up, cached page when offline.
  // ignoreSearch so old links with a query string still open offline.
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
