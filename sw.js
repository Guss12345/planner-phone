// Keeps the app itself available offline. Your data is never cached here: it comes from OneDrive.
const CACHE = "planner-v3";
const SHELL = ["./", "index.html", "style.css", "app.js", "config.js", "lib/msal-browser.min.js", "manifest.webmanifest", "icon-192.png", "apple-touch-icon.png",
  "plans.js", "finance.js", "spiritual.js", "health.js", "travel.js", "projects.js", "kitchen.js", "alarms.js"];
// Each file is cached on its own, so one missing file doesn't stop the rest being kept.
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => { })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // Microsoft sign-in and OneDrive go straight to the network
  // Network first so updates arrive; fall back to the cached copy when offline.
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone();
    if (r.ok) caches.open(CACHE).then(c => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
