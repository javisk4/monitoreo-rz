/* =========================================================
   Refrigeración RZ — Avisos al teléfono (notificaciones push)
   Botón «Activar avisos»: pide permiso, suscribe este dispositivo
   y guarda la suscripción en Supabase. Cuando una alarma se abre o
   se resuelve, la función enviar-avisos manda la notificación aunque
   la app esté cerrada (sw.js la muestra).

   Requisitos: modo "supabase", HTTPS y CONFIG.vapidPublicKey.
   iPhone: solo con la app instalada (Compartir → Agregar a inicio), iOS 16.4+.
   ========================================================= */
import { aviso, icono } from "./ui.js";

const soportado = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const instalada = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

function claveBinaria(base64url) {
  const relleno = "=".repeat((4 - (base64url.length % 4)) % 4);
  const b64 = (base64url + relleno).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function nombreDispositivo() {
  const ua = navigator.userAgent;
  const so = /android/i.test(ua) ? "Android" : esIOS() ? "iPhone" : /windows/i.test(ua) ? "Windows" : /mac/i.test(ua) ? "Mac" : "Otro";
  const nav = /edg\//i.test(ua) ? "Edge" : /chrome|crios/i.test(ua) ? "Chrome" : /safari/i.test(ua) ? "Safari" : /firefox/i.test(ua) ? "Firefox" : "";
  return (so + " " + nav).trim();
}

export async function montarBotonAvisos(boton, datos, config) {
  if (!boton || datos.modo !== "supabase" || !config.vapidPublicKey) return;
  // En una copia local (127.0.0.1 / localhost) no se ofrecen avisos, y si quedó
  // una suscripción de antes se cancela: los avisos se activan en refrigeracionrz.com
  if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) {
    if (soportado()) {
      const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
      const sub = reg && (await reg.pushManager.getSubscription().catch(() => null));
      if (sub) {
        await datos.borrarSuscripcion(sub.endpoint).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
    }
    return;
  }
  boton.hidden = false;

  const registro = async () => navigator.serviceWorker.getRegistration();
  async function suscripcionActual() {
    if (!soportado()) return null;
    const reg = await registro();
    return reg ? reg.pushManager.getSubscription() : null;
  }
  async function pintar() {
    const activa = Boolean(await suscripcionActual()) && Notification.permission === "granted";
    boton.setAttribute("aria-pressed", String(activa));
    boton.innerHTML = icono("bell") + (activa ? "Avisos activados" : "Activar avisos");
  }

  boton.addEventListener("click", async () => {
    if (!soportado()) {
      aviso(esIOS() && !instalada()
        ? "En iPhone, primero instale la app: Safari → Compartir → «Agregar a inicio». Luego ábrala desde el ícono y active los avisos."
        : "Este navegador no permite avisos. Use Chrome en Android o instale la app.", "info");
      return;
    }
    const actual = await suscripcionActual();
    if (actual && Notification.permission === "granted") {
      // Desactivar en este dispositivo
      await datos.borrarSuscripcion(actual.endpoint).catch(() => {});
      await actual.unsubscribe();
      aviso("Avisos desactivados en este dispositivo.");
      return pintar();
    }
    const permiso = await Notification.requestPermission();
    if (permiso !== "granted") {
      aviso("Sin permiso no podemos avisarle. Puede activarlo en los ajustes del navegador (Notificaciones).", "info");
      return pintar();
    }
    try {
      const reg = (await registro()) || (await navigator.serviceWorker.register("sw.js"));
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveBinaria(config.vapidPublicKey) });
      const j = sub.toJSON();
      await datos.guardarSuscripcion({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, dispositivo: nombreDispositivo() });
      aviso("Listo: este dispositivo recibirá un aviso cuando una alarma se active o se resuelva, aunque la app esté cerrada.");
      // Notificación de prueba local, para que el usuario vea cómo se ve
      reg.showNotification("Avisos activados", {
        body: "Así le llegarán las alarmas de sus congeladores.",
        icon: "assets/img/icono-192.png", badge: "assets/img/icono-192.png", tag: "prueba-avisos"
      });
    } catch (e) {
      console.error(e);
      aviso("No se pudieron activar los avisos: " + e.message, "info");
    }
    pintar();
  });

  pintar();
}
