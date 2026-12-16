/* Agenda RZ: guarda la app para que abra sin internet.
   Pide primero a la red (para recibir cambios) y usa la copia si no hay conexión.
   Al cambiar archivos de la agenda, suba VERSION. */
const VERSION = "agenda-v1";
const ARCHIVOS = ["./", "index.html", "agenda.css", "agenda.js", "manifest.webmanifest",
  "icono-192.png", "icono-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  // Solo borra copias viejas de la agenda, no las del portal
  e.waitUntil(caches.keys()
    .then((claves) => Promise.all(claves.filter((k) => k.startsWith("agenda-") && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: "no-cache" })
      .then((res) => {
        if (res.ok) {
          const copia = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copia));
        }
        return res;
      })
      .catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error())
  );
});
