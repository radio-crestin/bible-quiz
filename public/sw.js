// For who opens the site without internet: a page that says so. Nothing else is kept here, so nobody is ever shown an old version.
const PAGE = "/offline";
self.addEventListener("install", (e) => e.waitUntil(caches.open("offline-1").then((kept) => kept.add(new Request(PAGE, { cache: "reload" }))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate" || new URL(e.request.url).pathname.startsWith("/api/")) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(PAGE)));
});
