/* =========================================================
   Refrigeración RZ — Proveedor de datos del MODO LOCAL
   Lee las lecturas REALES que recibe servidor/servidor-local.js
   (desde los ESP32 o desde el simulador). Implementa la misma
   interfaz que demo-data.js y data-supabase.js (ver data.js).

   Las alarmas las calcula el servidor (como en producción);
   el portal solo las muestra. El tiempo real llega por
   Server-Sent Events en /api/local/eventos.

   Es un modo de LABORATORIO: el inicio de sesión es simple y
   no protege los datos. No usarlo con clientes reales.
   ========================================================= */

import { resumenDiario } from "./stats.js";

const CLAVE_SESION = "rz-local-sesion";

function leerSesion() {
  try { return JSON.parse(localStorage.getItem(CLAVE_SESION)); } catch { return null; }
}
function guardarSesion(s) {
  try {
    if (s) localStorage.setItem(CLAVE_SESION, JSON.stringify(s));
    else localStorage.removeItem(CLAVE_SESION);
  } catch { /* modo privado */ }
}

async function pedir(ruta, opciones = {}) {
  let res;
  try {
    res = await fetch(ruta, {
      ...opciones,
      headers: { "Content-Type": "application/json", ...(opciones.headers || {}) },
      cache: "no-store"
    });
  } catch {
    throw new Error("No hay conexión con el servidor local. Revise que «npm run servidor» siga corriendo.");
  }
  const cuerpo = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(cuerpo.error || "El servidor local respondió con un error (" + res.status + ").");
  return cuerpo;
}

export function crearProveedorLocal(config = {}) {
  const base = (config.servidorLocal || "").replace(/\/$/, "");
  let info = null;
  const obtenerInfo = async () => (info ??= await pedir(base + "/api/local/info"));

  return {
    modo: "local",

    async getSession() {
      return leerSesion();
    },

    async signIn(email, clave) {
      const r = await pedir(base + "/api/local/login", { method: "POST", body: JSON.stringify({ email, clave }) });
      const sesion = { email: r.email, userId: "local", demo: false };
      guardarSesion(sesion);
      return sesion;
    },

    // En modo local el botón de acceso rápido entra con el usuario del laboratorio
    async signInDemo() {
      const sesion = { email: "laboratorio", userId: "local", demo: false };
      guardarSesion(sesion);
      return sesion;
    },

    async signOut() {
      guardarSesion(null);
    },

    async resetPassword() {
      return { local: true };
    },

    async verificarEnlace() {
      throw new Error("En el laboratorio local no hay contraseñas.");
    },

    async updatePassword() {
      throw new Error("En el laboratorio local no hay contraseñas.");
    },

    async getComercio() {
      return { ...(await obtenerInfo()).comercio };
    },

    // Siempre pide la lista al servidor: puede cambiar el modo presentación
    async listEquipos() {
      info = await pedir(base + "/api/local/info");
      return info.equipos.map((e) => ({ ...e }));
    },

    async getLecturas(equipoId, desde, hasta = Date.now()) {
      const q = new URLSearchParams({ equipo: equipoId, desde: String(desde), hasta: String(hasta) });
      return pedir(base + "/api/local/lecturas?" + q);
    },

    async listAlarmas({ equipoId = null, estados = null, desde = null } = {}) {
      const todas = await pedir(base + "/api/local/alarmas");
      return todas
        .filter((a) => !equipoId || a.equipo_id === equipoId)
        .filter((a) => !estados || estados.includes(a.estado))
        .filter((a) => !desde || a.fin === null || a.inicio >= desde)
        .sort((a, b) => b.inicio - a.inicio);
    },

    async reconocerAlarma(alarmaId) {
      const sesion = leerSesion();
      await pedir(base + "/api/local/reconocer", {
        method: "POST",
        body: JSON.stringify({ id: alarmaId, por: sesion ? sesion.email : "laboratorio" })
      });
    },

    async getBitacora(equipoId, desde, hasta = Date.now()) {
      const equipo = (await this.listEquipos()).find((e) => e.id === equipoId);
      if (!equipo) throw new Error("No encontramos ese equipo.");
      const [lecturas, alarmas] = await Promise.all([
        this.getLecturas(equipoId, desde, hasta),
        this.listAlarmas({ equipoId })
      ]);
      return resumenDiario(lecturas, equipo, alarmas, desde, hasta);
    },

    /* Configuración de equipos (contraseña del laboratorio en servidor/equipos-local.json) */
    async pausarEquipo(clave, id, motivo) {
      const r = await pedir(base + "/api/local/admin/pausar", { method: "POST", body: JSON.stringify({ clave, id, motivo }) });
      if (r.ok !== true) throw new Error(r.error || "No se pudo apagar.");
    },

    async reanudarEquipo(clave, id) {
      const r = await pedir(base + "/api/local/admin/reanudar", { method: "POST", body: JSON.stringify({ clave, id }) });
      if (r.ok !== true) throw new Error(r.error || "No se pudo encender.");
    },

    async verificarClaveAdmin(clave) {
      return (await pedir(base + "/api/local/admin/verificar", { method: "POST", body: JSON.stringify({ clave }) })).ok === true;
    },

    async guardarEquipo(clave, datos) {
      const r = await pedir(base + "/api/local/admin/equipo", { method: "POST", body: JSON.stringify({ clave, ...datos }) });
      if (r.ok !== true) throw new Error(r.error || "No se pudo guardar.");
    },

    subscribe({ onLectura, onAlarma } = {}) {
      // Agrupa avisos seguidos (un lote de 3 nodos) en un solo repintado
      let pendiente = null;
      const programar = (fn, arg) => {
        clearTimeout(pendiente);
        pendiente = setTimeout(() => fn && fn(arg), 300);
      };

      const fuente = new EventSource(base + "/api/local/eventos");
      fuente.addEventListener("lectura", (e) => {
        const l = JSON.parse(e.data);
        programar(onLectura, l.t === null ? null : l);
      });
      fuente.addEventListener("alarma", () => programar(onAlarma));

      // El silencio no genera eventos: refresca cada minuto "hace X min" y "Sin datos"
      const temporizador = setInterval(() => { if (onLectura) onLectura(null); }, 60 * 1000);

      return () => {
        clearInterval(temporizador);
        clearTimeout(pendiente);
        fuente.close();
      };
    }
  };
}
