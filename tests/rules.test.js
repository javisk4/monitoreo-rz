/* =========================================================
   Pruebas de js/portal/rules.js (sin dependencias)
   - En el navegador: abrir tests/index.html con Live Server.
   - Con Node:        node tests/run-node.js
   ========================================================= */

import {
  PERFILES, equipoDesdePerfil, excursiones, detectarAlarmas,
  estadoEquipo, estadoAlarma, debeNotificar, reglasVigentes, pausaActiva
} from "../js/portal/rules.js";

const MIN = 60 * 1000;
const T0 = Date.UTC(2026, 10, 2, 12, 0); // instante fijo: las pruebas no dependen del reloj

/** Serie de lecturas cada 5 min a partir de T0. */
function serie(temps, inicio = T0, pasoMin = 5) {
  return temps.map((temp, i) => ({ t: inicio + i * pasoMin * MIN, temp }));
}
const ultimoT = (lecturas) => lecturas[lecturas.length - 1].t;

const refri = equipoDesdePerfil("res-cerdo");   // umbral 7 °C, 15 min
const congelador = equipoDesdePerfil("congelado"); // umbral −12 °C

const casos = [];
function caso(nombre, fn) { casos.push({ nombre, fn }); }
function igual(obtenido, esperado, que) {
  if (obtenido !== esperado) {
    throw new Error(que + ": se esperaba " + JSON.stringify(esperado) + " y se obtuvo " + JSON.stringify(obtenido));
  }
}

/* ---------- Casos ---------- */

caso("Lectura en rango → estado OK, sin alarmas", () => {
  const l = serie([3.2, 3.5, 3.1, 3.8, 3.4]);
  const ahora = ultimoT(l) + 2 * MIN;
  igual(detectarAlarmas(refri, l, ahora).length, 0, "cantidad de alarmas");
  igual(estadoEquipo(refri, l, ahora).estado, "ok", "estado");
});

caso("Perfiles precargados según la norma", () => {
  igual(PERFILES["res-cerdo"].umbral_alarma, 7, "umbral res");
  igual(PERFILES.camara.meta, 5, "meta cámara");
  igual(PERFILES.pollo.meta, 4.4, "meta pollo");
  igual(PERFILES.pescado.meta, 4, "meta pescado");
  igual(PERFILES.congelado.umbral_alarma, -12, "umbral congelación");
  igual(PERFILES.congelado.meta, -18, "meta congelación");
  igual(refri.min_persistencia, 15, "persistencia por defecto");
  igual(refri.min_sin_datos, 15, "sin datos por defecto");
});

caso("Pico corto de 10 min (puerta abierta) → NO alarma", () => {
  // 3 lecturas sobre 7 °C: 0, 5 y 10 min → 10 min < 15 min
  const l = serie([3.5, 8.6, 9.1, 8.2, 5.0, 3.9]);
  const ahora = ultimoT(l) + MIN;
  igual(detectarAlarmas(refri, l, ahora).length, 0, "cantidad de alarmas");
  const ex = excursiones(refri, l);
  igual(ex.length, 1, "se registra la excursión");
  igual(ex[0].alarma, false, "la excursión no es alarma");
  igual(estadoEquipo(refri, l, ahora).estado, "ok", "estado");
});

caso("Pico en curso que aún no persiste → OK, pero 'vigilando'", () => {
  const l = serie([3.5, 7.8, 8.1]);
  const est = estadoEquipo(refri, l, ultimoT(l) + MIN);
  igual(est.estado, "ok", "estado");
  igual(est.vigilando, true, "vigilando");
});

caso("Falla persistente (20 min sobre el umbral) → alarma con inicio correcto", () => {
  const l = serie([4.0, 7.5, 8.0, 8.4, 8.9, 9.3]);
  const ahora = ultimoT(l) + MIN;
  const alarmas = detectarAlarmas(refri, l, ahora);
  igual(alarmas.length, 1, "cantidad de alarmas");
  igual(alarmas[0].tipo, "temperatura_alta", "tipo");
  igual(alarmas[0].inicio, T0 + 5 * MIN, "inicio = primera lectura fuera de rango");
  igual(alarmas[0].fin, null, "sigue activa");
  igual(alarmas[0].valorMax, 9.3, "valor máximo");
  igual(estadoEquipo(refri, l, ahora).estado, "alerta", "estado");
});

caso("Exactamente 15 min sobre el umbral → alarma (límite inclusivo)", () => {
  const l = serie([4.0, 7.2, 7.4, 7.6, 7.8, 4.5]);
  const alarmas = detectarAlarmas(refri, l, ultimoT(l) + MIN);
  igual(alarmas.length, 1, "cantidad de alarmas");
});

caso("La alarma se resuelve al volver al rango", () => {
  const l = serie([4.0, 7.5, 8.0, 8.4, 8.9, 6.1, 4.2]);
  const alarmas = detectarAlarmas(refri, l, ultimoT(l) + MIN);
  igual(alarmas.length, 1, "cantidad de alarmas");
  igual(alarmas[0].fin, T0 + 25 * MIN, "fin = primera lectura de vuelta en rango");
  igual(estadoAlarma(alarmas[0], false), "resuelta", "estado de la alarma");
});

caso("Silencio del nodo por 20 min → alarma 'sin datos'", () => {
  const l = serie([3.4, 3.6, 3.5]);
  const ahora = ultimoT(l) + 20 * MIN;
  const alarmas = detectarAlarmas(refri, l, ahora);
  igual(alarmas.length, 1, "cantidad de alarmas");
  igual(alarmas[0].tipo, "sin_datos", "tipo");
  igual(alarmas[0].inicio, ultimoT(l), "inicio = último dato recibido");
  igual(alarmas[0].fin, null, "sigue activa");
  igual(estadoEquipo(refri, l, ahora).estado, "sin_datos", "estado");
});

caso("Silencio de 10 min → todavía no alarma", () => {
  const l = serie([3.4, 3.6, 3.5]);
  igual(detectarAlarmas(refri, l, ultimoT(l) + 10 * MIN).length, 0, "cantidad de alarmas");
});

caso("Hueco en el historial (apagón) → alarma 'sin datos' resuelta", () => {
  const antes = serie([3.4, 3.5, 3.3]);
  const despues = serie([4.1, 3.9, 3.6], ultimoT(antes) + 150 * MIN);
  const alarmas = detectarAlarmas(refri, antes.concat(despues), ultimoT(despues) + MIN);
  igual(alarmas.length, 1, "cantidad de alarmas");
  igual(alarmas[0].tipo, "sin_datos", "tipo");
  igual(alarmas[0].fin, ultimoT(antes) + 150 * MIN, "fin = primer dato después del hueco");
});

caso("Congelación: −13 °C en rango, −10 °C por 20 min alarma", () => {
  const ok = serie([-18.5, -17.9, -13.0, -14.2]);
  igual(detectarAlarmas(congelador, ok, ultimoT(ok) + MIN).length, 0, "−13 °C no alarma");
  const falla = serie([-18.0, -11.5, -11.0, -10.4, -10.1]);
  const alarmas = detectarAlarmas(congelador, falla, ultimoT(falla) + MIN);
  igual(alarmas.length, 1, "−10 °C sostenido alarma");
  igual(alarmas[0].tipo, "temperatura_alta", "tipo");
});

caso("Meta y umbral son distintos: sobre la meta no es alarma", () => {
  const l = serie([5.6, 6.0, 6.4, 6.2, 6.1, 6.3]); // sobre 5 °C (meta), bajo 7 °C (umbral)
  const est = estadoEquipo(refri, l, ultimoT(l) + MIN);
  igual(est.estado, "ok", "estado");
  igual(est.sobreMeta, true, "sobre la meta");
});

caso("Sin lecturas → sin datos", () => {
  igual(estadoEquipo(refri, [], T0).estado, "sin_datos", "estado");
});

caso("Una alarma revisada no vuelve a avisar", () => {
  const l = serie([4.0, 7.5, 8.0, 8.4, 8.9]);
  const ep = detectarAlarmas(refri, l, ultimoT(l) + MIN)[0];
  const activa = { ...ep, estado: estadoAlarma(ep, false) };
  const revisada = { ...ep, estado: estadoAlarma(ep, true) };
  igual(activa.estado, "activa", "estado sin revisar");
  igual(debeNotificar(activa), true, "la activa avisa");
  igual(revisada.estado, "reconocida", "estado revisada");
  igual(debeNotificar(revisada), false, "la revisada no avisa");
});

caso("Modo presentación: 1 min sobre el umbral (lecturas cada 10 s) → alarma", () => {
  const l = Array.from({ length: 8 }, (_, i) => ({ t: T0 + i * 10000, temp: i === 0 ? -18 : -10 }));
  const ahora = ultimoT(l) + 1000;
  const enPresentacion = { ...congelador, presentacion_hasta: ahora + 4 * MIN };
  igual(detectarAlarmas(enPresentacion, l, ahora).length, 1, "alarma en presentación");
  igual(detectarAlarmas(congelador, l, ahora).length, 0, "sin presentación no alarma (faltan 15 min)");
  igual(reglasVigentes(enPresentacion, ahora).en_presentacion, true, "marca de presentación");
});

caso("Modo presentación vencido → vuelven las reglas normales", () => {
  const vencido = { ...congelador, presentacion_hasta: T0 - MIN };
  igual(reglasVigentes(vencido, T0).min_persistencia, 15, "persistencia normal");
  igual(reglasVigentes(vencido, T0).min_sin_datos, 15, "sin datos normal");
});

caso("Equipo apagado: no hay alarmas y el estado es 'pausa'", () => {
  const l = serie([-18, -11, -10, -9, -8, -7]);
  const ahora = ultimoT(l) + 30 * MIN;
  const apagado = { ...congelador, pausas: [{ inicio: ultimoT(l) + MIN, fin: null, motivo: "Mantenimiento" }] };
  igual(detectarAlarmas(apagado, l, ahora).filter((e) => e.fin === null).length, 0, "ninguna alarma abierta");
  igual(estadoEquipo(apagado, l, ahora).estado, "pausa", "estado");
  igual(pausaActiva(apagado, ahora).motivo, "Mantenimiento", "motivo");
});

caso("El hueco por equipo apagado no es 'sin datos'", () => {
  const antes = serie([-19, -19.2, -19.1]);
  const despues = serie([-19.3, -19.1], ultimoT(antes) + 120 * MIN);
  const eq = { ...congelador, pausas: [{ inicio: ultimoT(antes) + 2 * MIN, fin: ultimoT(antes) + 118 * MIN, motivo: "Limpieza" }] };
  igual(detectarAlarmas(eq, antes.concat(despues), ultimoT(despues) + MIN).length, 0, "sin alarma por el hueco");
  igual(detectarAlarmas(congelador, antes.concat(despues), ultimoT(despues) + MIN).length, 1, "sin el apagado, sí sería alarma");
});

caso("Al volver a encender, el silencio se cuenta desde el encendido", () => {
  const l = serie([-19, -19.2]);
  const encendido = ultimoT(l) + 60 * MIN;
  const eq = { ...congelador, pausas: [{ inicio: ultimoT(l) + MIN, fin: encendido, motivo: "Reparación" }] };
  igual(estadoEquipo(eq, l, encendido + 5 * MIN).estado, "ok", "recién encendido: todavía no es sin datos");
  igual(estadoEquipo(eq, l, encendido + 20 * MIN).estado, "sin_datos", "20 min después sin lecturas: sí");
});

/* ---------- Ejecución ---------- */
export function correr() {
  return casos.map(({ nombre, fn }) => {
    try {
      fn();
      return { nombre, ok: true };
    } catch (e) {
      return { nombre, ok: false, error: e.message };
    }
  });
}
