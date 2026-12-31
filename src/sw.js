// Keeps the app and road list working without signal. Map tiles still need a connection.
// The build fills in both values; the version changes whenever any file does.
const VERSION = "__VERSION__";
const FILES = ["__FILES__"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== VERSION).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// File names change with their contents, so headers such as Vary don't matter for matching.
const cached = (request) => caches.match(request, { ignoreVary: true });

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  // Sign-in and ratings must always reach the server.
  if (request.method !== "GET" || origin !== location.origin || pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    // Prefer the newest page, but don't leave a driver on weak signal waiting for it.
    const slow = new Promise((_, reject) => setTimeout(reject, 4000));
    event.respondWith(Promise.race([fetch(request), slow]).catch(async () => (await cached(pathname)) ?? (await cached("/")) ?? fetch(request)));
    return;
  }
  event.respondWith(cached(request).then((hit) => hit ?? fetch(request)));
});
