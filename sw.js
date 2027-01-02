// DrowsyCraft Service Worker — offline-first cache strategy
const CACHE_NAME = "sleep-optimizer-v145";

const ASSETS = [
  "./",
  "./index.html",
  "./privacy.html",
  "./formulas.js",
  "./dreamteam.js",
  "./dreamteam-worker.js",
  "./dishart.js",
  "./events.js",
  "./events.json",
  "./sounds.js",
  "./sync.js",
  "./matchpoint.js",
  "./photos.js",
  "./medals.js",
  "./cloud.js",
  "./holiday-day.jpg",
  "./holiday-night.jpg",
  "./holiday-friends.jpg",
  "./player-faces.webp",
  "./menu-art.webp",
  "./bar-art.webp",
  "./safedata.js",
  "./scanparse.js",
  "./scanreader.js",
  "./shinylook.js",
  "./spanish.js",
  "./spanish.txt",
  "./app.js",
  "./gameData.json",
  "./species-sprite-ids.json",
  "./manifest.json",
  "./icon-header.png",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-192.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png",
  "./favicon-32.png",
  "./favicon-16.png",
  "https://cdnjs.cloudflare.com/ajax/libs/react/18.2.0/umd/react.production.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.2.0/umd/react-dom.production.min.js",
  "https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@500;700;800&text=%20!%22%23%24%25%26'()*%2B%2C-.%2F0123456789%3A%3B%3C%3D%3E%3F%40ABCDEFGHIJKLMNOPQRSTUVWXYZ%5B%5C%5D%5E_%60abcdefghijklmnopqrstuvwxyz%7B%7C%7D~%C3%81%C3%89%C3%8D%C3%93%C3%9A%C3%9C%C3%91%C3%A1%C3%A9%C3%AD%C3%B3%C3%BA%C3%BC%C3%B1%C2%A1%C2%BF%C2%B7%C3%97%E2%80%A6%E2%80%93%E2%80%94%E2%88%92%E2%80%99%E2%80%98%E2%80%9C%E2%80%9D%E2%86%A9%E2%9C%93%C2%B0&display=swap",
  "https://unpkg.com/@phosphor-icons/web@2.1.1/src/fill/style.css"
];

// Install: pre-cache all assets
self.addEventListener("install", (event) => {
  event.waitUntil(
    // "reload" skips the browser's own cache, which can hold the previous version for 10 minutes
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: "reload" }))))
  );
  self.skipWaiting();
});

// Activate: clean old caches
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Fetch: cache-first, fallback to network, update cache in background
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  // The cloud Box (Firebase sign-in and data) must always be live, never kept here
  const host = new URL(event.request.url).hostname;
  if (host !== "fonts.googleapis.com" && /(^|\.)(googleapis\.com|firebaseapp\.com|google\.com)$/.test(host)) return;
  // Asked for as it is now (events.json): from the site, keeping it for when there's no internet
  if (event.request.cache === "no-store") {
    event.respondWith(fetch(event.request).then((response) => {
      if (response.status === 200) {
        const clone = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)));
      }
      return response;
    }));
    return;
  }
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const ours = new URL(event.request.url).origin === self.location.origin;
      const fetchPromise = fetch(event.request, ours ? { cache: "no-cache" } : undefined)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});

// Board notifications (scripts/board-reminder.cjs and board-news.cjs send them through Firebase Cloud Messaging)
self.addEventListener("push", (event) => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch (e) { msg = {}; }
  const d = msg.data || msg.notification || {};
  event.waitUntil(self.registration.showNotification(d.title || "DrowsyCraft", {
    body: d.body || "Post your Drowsy Power on the Board.",
    icon: "./icon-192.png", badge: "./favicon-32.png", tag: d.tag || "board-reminder", renotify: true, // the new one replaces the last, with its own sound
    data: { url: d.url || "./#board" },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "./#board", self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.startsWith(self.registration.scope));
    return open ? open.navigate(url).then((c) => (c || open).focus()) : self.clients.openWindow(url);
  }));
});
