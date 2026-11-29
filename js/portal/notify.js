/* =========================================================
   Refrigeración RZ — Notificadores de alarmas
   Un notificador es cualquier objeto con:
     { nombre: string, enviar(alarma, equipo, comercio): Promise|void }

   En el navegador hay dos: "consola" y "pantalla" (aviso visual +
   aviso en pantalla). Solo funcionan mientras el portal está abierto;
   con la app cerrada avisan las notificaciones push (push.js + sw.js).
   Los avisos reales (push, Pushover, SMS, llamada) deben salir del
   servidor: ver docs/notificaciones.md.
   ========================================================= */

import { debeNotificar } from "./rules.js";
import { formatHora } from "./format.js";

const CLAVE_AVISADAS = "rz-alarmas-avisadas";
const notificadores = [];

export function registrarNotificador(notificador) {
  if (!notificador || !notificador.nombre || typeof notificador.enviar !== "function") {
    throw new Error("Un notificador necesita 'nombre' y 'enviar(alarma, equipo, comercio)'.");
  }
  if (!notificadores.some((n) => n.nombre === notificador.nombre)) notificadores.push(notificador);
}

/** Texto común para cualquier canal: "Carnicería Demo · Congelador 1: temperatura alta desde 9:40 p. m." */
export function textoAlarma(alarma, equipo, comercio) {
  const que = alarma.tipo === "sin_datos" ? "sin datos" : "temperatura alta";
  // formatHora ya termina en "m.", por eso no se agrega otro punto
  return comercio.nombre + " · " + equipo.nombre + ": " + que + " desde las " + formatHora(alarma.inicio);
}

/* ---------- Notificador de consola ---------- */
export const notificadorConsola = {
  nombre: "consola",
  enviar(alarma, equipo, comercio) {
    console.warn("[RZ alarma]", textoAlarma(alarma, equipo, comercio), alarma);
  }
};

/* ---------- Notificador de pantalla (aviso visible mientras el portal está abierto) ---------- */
export function crearNotificadorPantalla(mostrarAviso) {
  return {
    nombre: "pantalla",
    enviar(alarma, equipo, comercio) {
      mostrarAviso(textoAlarma(alarma, equipo, comercio), "alarma");
    }
  };
}

/* ---------- Envío ---------- */
function leerAvisadas() {
  try { return JSON.parse(localStorage.getItem(CLAVE_AVISADAS)) || []; } catch (e) { return []; }
}
function guardarAvisadas(ids) {
  try { localStorage.setItem(CLAVE_AVISADAS, JSON.stringify(ids.slice(-200))); } catch (e) { /* modo privado */ }
}

/**
 * Avisa por todos los notificadores las alarmas ACTIVAS que todavía no se
 * habían avisado. Una alarma revisada (reconocida) o resuelta no avisa.
 */
export async function notificarNuevas(alarmas, equiposPorId, comercio) {
  const avisadas = leerAvisadas();
  const nuevas = alarmas.filter((a) => debeNotificar(a) && !avisadas.includes(a.id));
  for (const alarma of nuevas) {
    const equipo = equiposPorId.get(alarma.equipo_id);
    for (const n of notificadores) {
      try {
        await n.enviar(alarma, equipo, comercio);
      } catch (e) {
        console.error("Falló el notificador " + n.nombre, e);
      }
    }
  }
  if (nuevas.length) guardarAvisadas(avisadas.concat(nuevas.map((a) => a.id)));
  return nuevas;
}
