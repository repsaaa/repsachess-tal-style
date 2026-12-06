const CACHE_NAME = "repsachess-shell-v5";
const BUILD_ASSETS = [];
const scopedUrl = (path) => new URL(path, self.registration.scope).toString();
const CORE_ASSETS = [
  "",
  "index.html",
  "manifest.webmanifest",
  "icons/repsachess.svg",
  "icons/repsachess.png",
  "engine/stockfish-19-lite-single.js",
  "engine/stockfish-19-lite-single.wasm",
  "engine/NOTICE.txt",
  "engine/Copying.txt",
  ...BUILD_ASSETS
].map(scopedUrl);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && request.destination !== "document") {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      }).catch(() => caches.match(scopedUrl("index.html")));
    })
  );
});
