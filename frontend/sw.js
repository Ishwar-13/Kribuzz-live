/* Krikbuzz Live Service Worker v8 — Network-first for live UI freshness, offline fallback for PWA */

const CACHE_NAME = "krikbuzz-live-v9";
const APP_SHELL = [
  "/",
  "/static/styles.css?v=9",
  "/static/themes.css?v=9",
  "/static/animations.css?v=9",
  "/static/app.js?v=9",
  "/manifest.webmanifest",
  "/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Never cache live mutations, auth, health, or WebSockets
  if (url.pathname === "/ws" || (url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/matches"))) {
    return;
  }

  // Network-first everywhere else so deploys ALWAYS appear immediately, while still working offline!
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

self.addEventListener("push", (event) => {
  let payload = { title: "WICKET!", body: "A wicket just fell on Krikbuzz Live!" };
  if (event.data) {
    try { payload = event.data.json(); } catch { payload.body = event.data.text(); }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || "Krikbuzz Live", {
      body: payload.body || "Check the live scorecard",
      icon: "/icon.svg",
      badge: "/icon.svg",
      tag: "krikbuzz-wicket",
      renotify: true,
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) return clients[0].focus();
      return self.clients.openWindow("/");
    })
  );
});
