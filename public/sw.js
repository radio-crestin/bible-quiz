// For who opens the site without internet: a page that says so. Nothing else is kept here, so nobody is ever shown an old version.
const PAGE = "/offline";
const KEPT = "offline-2"; // another number whenever that page changes
self.addEventListener("install", (e) => e.waitUntil(caches.open(KEPT).then((kept) => kept.add(new Request(PAGE, { cache: "reload" }))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(Promise.all([self.clients.claim(), caches.keys().then((all) => Promise.all(all.filter((name) => name !== KEPT).map((name) => caches.delete(name))))])));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate" || new URL(e.request.url).pathname.startsWith("/api/")) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(PAGE)));
});
