/* =========================================================
   Refrigeración RZ — Formatos para el portal
   - Horas en America/Costa_Rica, reloj de 12 h ("9:05 p. m.")
   - Temperaturas con un decimal y coma ("−18,2 °C")
   ========================================================= */

export const ZONA = "America/Costa_Rica";
const MINUTO = 60 * 1000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;
const MENOS = "−"; // signo menos tipográfico

const partesFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: ZONA,
  year: "numeric", month: "numeric", day: "numeric",
  hour: "numeric", minute: "numeric", hourCycle: "h23"
});
const diaSemanaFmt = new Intl.DateTimeFormat("es-CR", { timeZone: ZONA, weekday: "short" });
const mesFmt = new Intl.DateTimeFormat("es-CR", { timeZone: ZONA, month: "short" });

/** Año, mes, día, hora y minuto de un instante en hora de Costa Rica. */
export function partesCR(ms) {
  const p = {};
  partesFmt.formatToParts(new Date(ms)).forEach((x) => { p[x.type] = x.value; });
  return {
    anio: +p.year, mes: +p.month, dia: +p.day,
    hora: +p.hour % 24, minuto: +p.minute
  };
}

/** Diferencia entre la hora local de Costa Rica y UTC, en ms (CR: −6 h todo el año). */
function desfaseCR(ms) {
  const p = partesCR(ms);
  const comoUTC = Date.UTC(p.anio, p.mes - 1, p.dia, p.hora, p.minuto);
  return comoUTC - Math.floor(ms / MINUTO) * MINUTO;
}

/** Instante de las 00:00 (hora CR) del día al que pertenece ms. */
export function inicioDiaCR(ms) {
  const p = partesCR(ms);
  return Date.UTC(p.anio, p.mes - 1, p.dia) - desfaseCR(ms);
}

/** Instante de una hora local CR (h:min) en el mismo día de ms. */
export function horaDelDiaCR(ms, h, min = 0) {
  return inicioDiaCR(ms) + h * HORA + min * MINUTO;
}

/** Clave "AAAA-MM-DD" del día en hora CR (para agrupar). */
export function claveDiaCR(ms) {
  const p = partesCR(ms);
  return p.anio + "-" + String(p.mes).padStart(2, "0") + "-" + String(p.dia).padStart(2, "0");
}

/** "9:05 p. m." */
export function formatHora(ms) {
  const p = partesCR(ms);
  const h12 = p.hora % 12 === 0 ? 12 : p.hora % 12;
  return h12 + ":" + String(p.minuto).padStart(2, "0") + (p.hora < 12 ? " a. m." : " p. m.");
}

/** "lun 2 nov" */
export function formatFecha(ms) {
  const p = partesCR(ms);
  return limpiar(diaSemanaFmt.format(ms)) + " " + p.dia + " " + limpiar(mesFmt.format(ms));
}

/** "02-nov-2026" (dd-mmm-aaaa): formato de los reportes, la bitácora y el PDF */
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export function formatFechaCorta(ms) {
  const p = partesCR(ms);
  return String(p.dia).padStart(2, "0") + "-" + MESES_CORTOS[p.mes - 1] + "-" + p.anio;
}

/** "hoy 9:05 p. m.", "ayer 11:20 a. m." o "lun 2 nov, 9:05 p. m." */
export function formatFechaHora(ms, ahora = Date.now()) {
  const dias = Math.round((inicioDiaCR(ahora) - inicioDiaCR(ms)) / DIA);
  if (dias === 0) return "hoy " + formatHora(ms);
  if (dias === 1) return "ayer " + formatHora(ms);
  return formatFecha(ms) + ", " + formatHora(ms);
}

/** Número con un decimal y coma: −18,2 */
export function formatNumero(valor, decimales = 1) {
  if (valor === null || valor === undefined || Number.isNaN(valor)) return "—";
  const redondeado = Number(valor.toFixed(decimales));
  const texto = Math.abs(redondeado).toFixed(decimales).replace(".", ",");
  return (redondeado < 0 ? MENOS : "") + texto;
}

/** Temperatura: "−18,2 °C" */
export function formatTemp(valor) {
  const n = formatNumero(valor);
  return n === "—" ? n : n + " °C";
}

/** Duración legible: "8 min", "2 h 15 min", "3 d 4 h" */
export function formatDuracion(ms) {
  if (ms < MINUTO) return "menos de 1 min";
  const min = Math.round(ms / MINUTO);
  if (min < 60) return min + " min";
  const h = Math.floor(min / 60);
  if (h < 24) return h + " h" + (min % 60 ? " " + (min % 60) + " min" : "");
  const d = Math.floor(h / 24);
  return d + " d" + (h % 24 ? " " + (h % 24) + " h" : "");
}

/** "hace 3 min" */
export function formatHace(ms, ahora = Date.now()) {
  const dif = ahora - ms;
  if (dif < MINUTO) return "hace menos de 1 min";
  return "hace " + formatDuracion(dif);
}

// Intl en español agrega puntos o mayúsculas según el navegador ("lun." / "nov.")
function limpiar(texto) {
  return texto.replace(".", "").toLowerCase();
}
