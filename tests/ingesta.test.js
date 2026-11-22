/* =========================================================
   Pruebas de servidor/ingesta.js (validación de lecturas del ESP32)
   Con Node: node tests/run-node.js   (o: npm test)
   ========================================================= */

import {
  validarLecturas, agregarSinDuplicar, promedioMuestras, lecturaValidaDS18B20, MAX_LECTURAS
} from "../servidor/ingesta.js";

const AHORA = Date.UTC(2026, 10, 16, 18, 0); // instante fijo
const SEG = Math.floor(AHORA / 1000);

const casos = [];
function caso(nombre, fn) { casos.push({ nombre, fn }); }
function igual(obtenido, esperado, que) {
  if (JSON.stringify(obtenido) !== JSON.stringify(esperado)) {
    throw new Error(que + ": se esperaba " + JSON.stringify(esperado) + " y se obtuvo " + JSON.stringify(obtenido));
  }
}

caso("Una lectura suelta con ts en segundos se acepta y se redondea a 2 decimales", () => {
  const r = validarLecturas({ device_id: "x", ts: SEG - 60, temperatura_c: -18.444 }, AHORA);
  igual(r.filas, [{ t: AHORA - 60000, temp: -18.44 }], "filas");
  igual(r.rechazadas.length, 0, "rechazadas");
});

caso("Sin ts se usa la hora de llegada; ts ISO 8601 también sirve", () => {
  igual(validarLecturas({ temperatura_c: 4 }, AHORA).filas[0].t, AHORA, "sin ts");
  igual(validarLecturas({ ts: "2026-11-16T17:55:00Z", temperatura_c: 4 }, AHORA).filas[0].t, AHORA - 5 * 60000, "ISO");
});

caso("Lote después de un corte de internet: se aceptan todas con su hora original", () => {
  const lecturas = [0, 1, 2].map((i) => ({ ts: SEG - 900 + i * 300, temperatura_c: -18 + i * 0.1 }));
  const r = validarLecturas({ device_id: "x", lecturas }, AHORA);
  igual(r.filas.length, 3, "aceptadas");
});

caso("Lote vacío o de más de 288 lecturas → error de petición (400)", () => {
  igual(Boolean(validarLecturas({ lecturas: [] }, AHORA).error), true, "vacío");
  const muchas = Array.from({ length: MAX_LECTURAS + 1 }, () => ({ temperatura_c: 4 }));
  igual(Boolean(validarLecturas({ lecturas: muchas }, AHORA).error), true, "demasiadas");
});

caso("Se rechazan: sonda desconectada (−127), fuera de rango, ts futuro, ts muy viejo y texto", () => {
  const r = validarLecturas({ lecturas: [
    { ts: SEG, temperatura_c: -127 },
    { ts: SEG, temperatura_c: 85 },
    { ts: SEG + 600, temperatura_c: 4 },
    { ts: SEG - 31 * 86400, temperatura_c: 4 },
    { ts: SEG, temperatura_c: "abc" },
    { ts: SEG, temperatura_c: null },
    { ts: SEG, temperatura_c: 4 }
  ] }, AHORA);
  igual(r.filas.length, 1, "solo la válida");
  igual(r.rechazadas.map((x) => x.indice), [0, 1, 2, 3, 4, 5], "índices rechazados");
});

caso("Reenviar el mismo lote no duplica lecturas", () => {
  const serie = [{ t: 1000, temp: 4 }];
  igual(agregarSinDuplicar(serie, [{ t: 1000, temp: 4 }, { t: 2000, temp: 5 }]), 1, "primera vez");
  igual(agregarSinDuplicar(serie, [{ t: 1000, temp: 4 }, { t: 2000, temp: 5 }]), 0, "reenvío");
  igual(serie.map((l) => l.t), [1000, 2000], "serie ordenada");
});

caso("Firmware: promedia 3 muestras y descarta −127 y 85 °C", () => {
  igual(promedioMuestras([-18.2, -18.4, -18.3]), -18.3, "promedio");
  igual(promedioMuestras([4.1, -127, 4.3]), 4.2, "ignora −127");
  igual(promedioMuestras([-127, -127, -127]), null, "sonda desconectada");
  igual(lecturaValidaDS18B20(85), false, "85 °C de encendido");
});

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
