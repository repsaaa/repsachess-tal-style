const CACHE_PREFIX = "repsachess-shell-";
const CACHE_NAME = "repsachess-shell-v15";
const BUILD_ASSETS = [];
const scopedUrl = (path) => new URL(path, self.registration.scope).toString();
const CORE_ASSETS = [
  "",
  "index.html",
  "manifest.webmanifest",
  "icons/repsachess.svg",
  "icons/repsachess.png",
  "pieces/cburnett/wP.svg",
  "pieces/cburnett/wN.svg",
  "pieces/cburnett/wB.svg",
  "pieces/cburnett/wR.svg",
  "pieces/cburnett/wQ.svg",
  "pieces/cburnett/wK.svg",
  "pieces/cburnett/bP.svg",
  "pieces/cburnett/bN.svg",
  "pieces/cburnett/bB.svg",
  "pieces/cburnett/bR.svg",
  "pieces/cburnett/bQ.svg",
  "pieces/cburnett/bK.svg",
  "engine/full/stockfish-19-single.js",
  "engine/NOTICE.txt",
  "engine/Copying.txt",
  ...BUILD_ASSETS
].map(scopedUrl);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "REPSACHESS_ACTIVATE_UPDATE") {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);
  const scopePath = new URL(self.registration.scope).pathname;
  if (request.method !== "GET" || requestUrl.origin !== self.location.origin || !requestUrl.pathname.startsWith(scopePath)) return;
  let cacheWritePromise = Promise.resolve();
  const responsePromise = caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && request.destination !== "document") {
          const clone = response.clone();
          cacheWritePromise = caches.open(CACHE_NAME)
            .then((cache) => cache.put(request, clone))
            .catch(() => undefined);
        }
        return response;
      }).catch(async () => {
        if (request.mode === "navigate") {
          const shell = await caches.match(scopedUrl("index.html"));
          if (shell) return shell;
        }
        throw new TypeError("repsachess resource is unavailable offline: " + requestUrl.pathname);
      });
    });
  event.respondWith(responsePromise);
  event.waitUntil(responsePromise.then(() => cacheWritePromise).catch(() => undefined));
});
