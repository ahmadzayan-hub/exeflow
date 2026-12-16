// ExecFlow service worker: opens the app offline once it has loaded once.
// It never touches /api/*: AI answers and sync are always live or fail visibly, never stale.
const VERSION = "execflow-v1";
// Static, content-hashed files: a different Origin or Accept-Encoding header must not make a cached copy invisible.
const MATCH = { ignoreVary: true };
const SHELL = ["./", "./index.html", "./manifest.webmanifest", "./favicon.svg"];

// The page that registers this worker has already loaded its scripts and styles, so the fetch handler never saw
// them. Read them from index.html and cache them now, otherwise the first offline reload has no code to run.
async function precache() {
  const cache = await caches.open(VERSION);
  await cache.addAll(SHELL);
  const html = await (await cache.match("./index.html", MATCH)).text();
  const urls = [...html.matchAll(/(?:src|href)="(\.?\/?assets\/[^"]+)"/g)].map((m) => new URL(m[1], self.registration.scope).href);
  await cache.addAll(urls);
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  // Pages: network first so a new deployment shows up, cached copy when offline.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html", MATCH)),
    );
    return;
  }

  // Built assets have hashed names: cache first.
  if (url.pathname.includes("/assets/")) {
    event.respondWith(
      caches.match(req, MATCH).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
            return res;
          }),
      ),
    );
    return;
  }

  // Everything else (icons, manifest): serve the cached copy and refresh it in the background.
  event.respondWith(
    caches.match(req, MATCH).then((hit) => {
      const net = fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => hit);
      return hit || net;
    }),
  );
});
