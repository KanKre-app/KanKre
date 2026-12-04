// Service worker KanKre : l'application entière est mise en cache à l'installation, puis servie depuis le cache (hors ligne).
// Les appels à l'API Gemini ne passent jamais par ici (autre origine) : rien de la photo ni de la clé n'est mis en cache.
const VERSION = "__VERSION__";
const CACHE = `kankre-${VERSION}`;
const FILES = __FILES__;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("kankre-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true }) || (req.mode === "navigate" ? await caches.match("./") : null);
    return hit || fetch(req);
  })());
});