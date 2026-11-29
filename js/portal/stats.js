/* =========================================================
   Refrigeración RZ — Estadísticas y resumen diario
   Funciones puras sobre lecturas { t, temp }.
   ========================================================= */

import { claveDiaCR, inicioDiaCR, horaDelDiaCR } from "./format.js";
import { INTERVALO_LECTURA_MIN } from "./rules.js";

const MINUTO = 60 * 1000;

// Lecturas de referencia de la bitácora (hora local CR)
export const HORAS_REFERENCIA = [
  { etiqueta: "7:00", h: 7 },
  { etiqueta: "12:00", h: 12 },
  { etiqueta: "17:00", h: 17 }
];
const TOLERANCIA_REFERENCIA = 10 * MINUTO;

/** Mínima, máxima, promedio y % del tiempo en rango (≤ umbral). */
export function estadisticas(lecturas, equipo) {
  if (!lecturas.length) return { n: 0, min: null, max: null, prom: null, pctEnRango: null };
  let min = Infinity, max = -Infinity, suma = 0, enRango = 0;
  for (const l of lecturas) {
    if (l.temp < min) min = l.temp;
    if (l.temp > max) max = l.temp;
    suma += l.temp;
    if (l.temp <= equipo.umbral_alarma) enRango++;
  }
  return {
    n: lecturas.length,
    min,
    max,
    prom: suma / lecturas.length,
    pctEnRango: (enRango / lecturas.length) * 100
  };
}

/** La lectura más cercana a "objetivo" dentro de ±10 min, o null. */
export function lecturaCercana(lecturas, objetivo) {
  let mejor = null;
  for (const l of lecturas) {
    const dif = Math.abs(l.t - objetivo);
    if (dif <= TOLERANCIA_REFERENCIA && (!mejor || dif < Math.abs(mejor.t - objetivo))) mejor = l;
  }
  return mejor;
}

/**
 * Resumen por día (hora CR) para la bitácora.
 * @param lecturas  lecturas del período, ordenadas
 * @param equipo    configuración del equipo (umbral_alarma)
 * @param alarmas   alarmas del equipo en el período (para observaciones)
 * @param desde, hasta  límites del período (ms)
 * @param intervaloMin  minutos entre lecturas (5 por defecto)
 */
export function resumenDiario(lecturas, equipo, alarmas, desde, hasta, intervaloMin = INTERVALO_LECTURA_MIN) {
  // Agrupar lecturas por día
  const porDia = new Map();
  for (const l of lecturas) {
    const clave = claveDiaCR(l.t);
    if (!porDia.has(clave)) porDia.set(clave, []);
    porDia.get(clave).push(l);
  }

  // Recorrer todos los días del período, aunque no tengan lecturas
  const filas = [];
  for (let dia = inicioDiaCR(desde); dia <= hasta; dia = inicioDiaCR(dia + 26 * 60 * MINUTO)) {
    const clave = claveDiaCR(dia);
    const delDia = porDia.get(clave) || [];
    const est = estadisticas(delDia, equipo);
    const finDia = inicioDiaCR(dia + 26 * 60 * MINUTO);
    filas.push({
      fecha: clave,
      inicio: dia,
      n: est.n,
      min: est.min,
      max: est.max,
      prom: est.prom,
      referencias: HORAS_REFERENCIA.map((r) => {
        const l = lecturaCercana(delDia, horaDelDiaCR(dia, r.h));
        return { etiqueta: r.etiqueta, temp: l ? l.temp : null };
      }),
      minutosFuera: delDia.filter((l) => l.temp > equipo.umbral_alarma).length * intervaloMin,
      alarmas: alarmas.filter((a) => a.inicio !== null && a.inicio >= dia && a.inicio < finDia),
      // Períodos apagados que tocan este día (recortados al día), para justificar el faltante
      pausas: (equipo.pausas || [])
        .filter((p) => p.inicio < finDia && (p.fin === null || p.fin > dia))
        .map((p) => ({ inicio: Math.max(p.inicio, dia), fin: p.fin === null ? null : Math.min(p.fin, finDia), motivo: p.motivo }))
    });
  }
  return filas;
}
