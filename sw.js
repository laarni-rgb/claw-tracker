/* Offline cache for Claw Tracker. Bump VERSION when files change. */
var VERSION = 'claw-tracker-v5';
var FILES = ['./', './index.html', './styles.css', './calc.js', './sync.js', './app.js', './manifest.webmanifest'];
self.addEventListener('install', function (e) {
  // cache: 'reload' skips the browser's HTTP cache so a new version never caches old files.
  e.waitUntil(caches.open(VERSION).then(function (c) {
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
// Stale-while-revalidate for the app's own files: open instantly from cache, refresh in background.
// Live owner data (textdb.dev) is another origin, so it is never cached here and always comes fresh.
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(VERSION).then(function (cache) {
    return cache.match(e.request, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(e.request).then(function (res) {
        if (res && res.ok) cache.put(e.request, res.clone());
        return res;
      }).catch(function () { return hit || cache.match('./index.html'); });
      return hit || net;
    });
  }));
});
