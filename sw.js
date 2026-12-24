// scripts/build.js swaps in a hash of the build, so every deploy installs and old caches get cleared.
const CACHE_NAME = 'trainguard-__BUILD__';
const ASSETS = ['./', './index.html', './manifest.json', './data/timetable.json', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', event => {
  // If any file fails, install fails and the previous worker and its cache stay in place.
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// A ticket shared to the installed app arrives as a form post, so its PNR is never in a web address. This worker answers
// it on the phone: the text waits in a cache of its own until the page takes it, moments later, and deletes it.
async function takeShare(request) {
  const form = await request.formData().catch(() => null);
  const text = form ? ['title', 'text', 'url'].map(k => form.get(k)).filter(v => typeof v === 'string' && v.trim()).join('\n') : '';
  const cache = await caches.open('trainguard-share');
  await cache.put('./shared-text', new Response(text));
  return Response.redirect('./?shared=1', 303);
}

// Cache first, because station networks stall rather than fail. Pages aren't stored at runtime, so shared links with a PNR never land in the cache.
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.origin === location.origin && url.pathname.endsWith('/share')) { event.respondWith(takeShare(event.request)); return; }
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then(hit => {
      if (hit) return hit;
      return fetch(event.request).catch(() => (event.request.mode === 'navigate' ? caches.match('./index.html') : Response.error()));
    })
  );
});
