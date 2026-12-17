/* =========================================================
   Refrigeración RZ — Service worker de la app (PWA)
   Permite instalar el portal en el teléfono desde Chrome.

   Estrategia: SIEMPRE se pide a la red primero, para que los datos
   y el código estén al día. La copia guardada solo se usa si no hay
   conexión, y los datos de Supabase nunca se guardan aquí.
   Al cambiar archivos del portal, suba VERSION para renovar la copia.
   También recibe los AVISOS (push) aunque la app esté cerrada.
   ========================================================= */
const VERSION = "rz-v18";
const BASICOS = ["portal.html", "login.html", "sin-conexion.html", "css/styles.css", "css/portal.css",
  "js/main.js", "assets/img/logo-rz.png", "assets/img/icono-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(BASICOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((claves) => Promise.all(claves.filter((k) => k.startsWith("rz-") && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Solo archivos propios; Supabase, fuentes y Chart.js van directo a la red
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/api/")) return;

  // cache: "no-cache" → siempre se le pregunta al servidor si hay versión nueva
  // (GitHub Pages pide guardar 10 min; sin esto, un cambio publicado tardaba en verse).
  // Si no cambió, el servidor responde "304" sin reenviar el archivo.
  e.respondWith(
    fetch(e.request, { cache: "no-cache" })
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

/* ---------- Avisos (notificaciones push) ----------
   Los envía la función enviar-avisos de Supabase cuando una alarma se
   abre o se resuelve. Al tocar el aviso se abre el detalle del equipo. */
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Monitoreo RZ", {
    body: d.body || "Hay novedades en sus equipos.",
    icon: "assets/img/icono-192.png",
    badge: "assets/img/icono-192.png",
    tag: d.tag || "rz-aviso",
    renotify: true,
    requireInteraction: Boolean(d.urgente),
    vibrate: d.urgente ? [300, 120, 300, 120, 300] : [120],
    data: { url: new URL(d.url || "portal.html", self.registration.scope).href }
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const destino = (e.notification.data && e.notification.data.url) || new URL("portal.html", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ventanas) => {
    // Si la app ya está abierta, se reutiliza esa ventana
    for (const v of ventanas) {
      if (v.url.startsWith(self.registration.scope) && "focus" in v) {
        v.navigate(destino);
        return v.focus();
      }
    }
    return self.clients.openWindow(destino);
  }));
});
