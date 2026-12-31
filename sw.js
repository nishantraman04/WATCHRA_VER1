/* WATCH-RA offline copy. The app's files are kept on the phone so that it opens without internet.
   With internet, every file is taken fresh from the site, so a new release shows at the next opening
   and nobody has to clear anything. Without internet, or when the site is slow, the stored copy is used. */
var CACHE = 'watchra-2.0.4';
var FILES = ['./', 'index.html', 'core.js', 'app.js', 'inv.js', 'sync.js', 'cloud.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
var WAIT_MS = 4000;   /* how long to wait for the site before the stored copy is shown */
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) { return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; /* sign-in, the study server and band data always go to the network */
  e.respondWith(new Promise(function (resolve) {
    var done = false;
    /* The page is told not to keep its own copy, so the browser asks here again at every opening. */
    function noKeep(r) { try { var h = new Headers(r.headers); h.set('cache-control', 'no-store'); return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h }); } catch (x) { return r; } }
    function stored(orElse) { return caches.match(e.request, { ignoreSearch: true }).then(function (hit) { if (done) return; if (hit) { done = true; resolve(noKeep(hit)); } else if (orElse) { done = true; resolve(orElse); } }); }
    var timer = setTimeout(function () { stored(null); }, WAIT_MS);
    fetch(e.request, { cache: 'no-cache' }).then(function (r) {
      clearTimeout(timer);
      if (r && r.ok) { var copy = r.clone(); caches.open(CACHE).then(function (c) { return c.put(e.request, copy); }).catch(function () {}); if (!done) { done = true; resolve(noKeep(r)); } }
      else stored(r);
    }, function () { clearTimeout(timer); stored(Response.error()); });
  }));
});
