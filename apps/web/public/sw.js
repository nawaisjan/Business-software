// Business Suite web app: the smallest service worker that makes it installable and shows a
// proper page when the phone has no internet (plans/research/mobile-web.md). The app needs the
// server, so nothing else is cached: pages always come from the network (a new version shows at
// once), and API, sign-in and scanner calls are never touched.
const CACHE = "bs-offline-v1";
const OFFLINE = ["/offline.html", "/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(OFFLINE.map((url) => new Request(url, { cache: "reload" })))));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          return (await event.preloadResponse) || (await fetch(request));
        } catch {
          return (await caches.match("/offline.html")) || Response.error();
        }
      })(),
    );
    return;
  }
  // The offline page's own picture, when offline.
  if (new URL(request.url).pathname === "/icon-192.png") {
    event.respondWith(fetch(request).catch(async () => (await caches.match("/icon-192.png")) || Response.error()));
  }
});
