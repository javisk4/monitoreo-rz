/* =========================================================
   Refrigeración RZ — Service worker de la app (PWA)
   Permite instalar el portal en el teléfono desde Chrome.

   Estrategia: SIEMPRE se pide a la red primero, para que los datos
   y el código estén al día. La copia guardada solo se usa si no hay
   conexión, y los datos de Supabase nunca se guardan aquí.
   Al cambiar archivos del portal, suba VERSION para renovar la copia.
   ========================================================= */
const VERSION = "rz-v1";
const BASICOS = ["portal.html", "login.html", "sin-conexion.html", "css/styles.css", "css/portal.css",
  "js/main.js", "assets/img/logo-rz.png", "assets/img/icono-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(BASICOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((claves) => Promise.all(claves.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Solo archivos propios; Supabase, fuentes y Chart.js van directo a la red
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/api/")) return;

  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copia = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copia));
        }
        return res;
      })
      .catch(async () => {
        const guardada = await caches.match(e.request, { ignoreSearch: e.request.mode === "navigate" });
        if (guardada) return guardada;
        if (e.request.mode === "navigate") return caches.match("sin-conexion.html");
        return Response.error();
      })
  );
});
