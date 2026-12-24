// Cache the app shell so the pages open instantly and survive a dead connection.
// Data is never cached here, it always comes from Firebase (or localStorage).
const SHELL = "taskhub-shell-v17";
const FILES = ["./", "./index.html", "./tasks.html", "./jobs.html", "./orders.html",
               "./calendar.html", "./roadmap.html", "./kb.html",
               "./manifest.json", "./icon-192.png", "./icon-512.png",
               "./favicon.svg", "./favicon.ico",
               "./favicon-32x32.png", "./favicon-16x16.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks =>
    Promise.all(ks.filter(k => k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;                       // never touch API writes
  if (url.origin !== self.location.origin) return;              // never cache Firebase/auth
  e.respondWith(
    fetch(e.request)
      .then(r => { const copy = r.clone(); caches.open(SHELL).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request).then(m => m || caches.match("./index.html")))
  );
});
