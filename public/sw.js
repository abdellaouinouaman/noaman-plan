// Network first, cache as fallback: updates show up at once, and the app still opens offline.
// Bump VERSION when you add or rename a file in SHELL.
const VERSION = "noaman-plan-v4";
const SHELL = [
  "./", "./index.html", "./planner.html", "./style.css", "./app.js", "./auth.js", "./core.js",
  "./login.js", "./planner.js", "./firebase-config.js", "./manifest.webmanifest",
  "./icons/icon.svg", "./icons/icon-180.png", "./icons/icon-192.png", "./icons/icon-512.png"
];
const SDK = ["app", "auth", "firestore"].map((n) => `https://www.gstatic.com/firebasejs/11.1.0/firebase-${n}.js`);
const CDN_HOSTS = ["www.gstatic.com", "fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION).then(async (cache) => {
      await cache.addAll(SHELL);
      await Promise.allSettled(SDK.map((url) => cache.add(url)));
      await self.skipWaiting();
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const ours = url.origin === self.location.origin;
  // Never intercept Firebase API or sign-in traffic.
  if (request.method !== "GET" || (!ours && !CDN_HOSTS.includes(url.hostname)) || url.pathname.startsWith("/__/")) return;

  const fetched = fetch(request).then((response) => ({ response, copy: response.ok ? response.clone() : null }));
  const network = fetched.then(({ response }) => response);
  // Registered right away, so a slow reply still refreshes the cache after the fallback was served.
  event.waitUntil(
    fetched
      .then(async ({ copy }) => copy && (await caches.open(VERSION)).put(request, copy))
      .catch(() => {})
  );
  const cached = () => caches.match(request, { ignoreSearch: ours });
  // On a weak connection, fall back to the saved copy instead of hanging.
  const slow = new Promise((resolve) => setTimeout(resolve, 4000)).then(cached);

  event.respondWith(
    Promise.race([network, slow.then((hit) => hit || network)])
      .catch(async () => (await cached()) || Response.error())
  );
});
