/* =========================================================
   Refrigeración RZ — Validación de lecturas de ingesta
   Funciones PURAS (sin red, sin disco, sin reloj): todo entra por
   parámetro para poder probarlas (tests/ingesta.test.js).

   Aplica las mismas reglas que la Edge Function de Supabase
   (supabase/functions/ingesta/index.ts) y el contrato de
   docs/esp32-api.md. Si cambias una, cambia la otra.
   ========================================================= */

export const MAX_LECTURAS = 288;                    // por petición: 24 h con una lectura cada 5 min
export const MAX_ADELANTO_MS = 2 * 60 * 1000;       // tolerancia del reloj del nodo hacia el futuro
export const MAX_ATRASO_MS = 30 * 24 * 3600 * 1000; // no aceptar lecturas más viejas que la retención
export const TEMP_MIN = -50;
export const TEMP_MAX = 60;

/** ts: segundos epoch (número) o texto ISO 8601. Sin ts → hora de llegada. Devuelve ms o null. */
export function parsearTiempo(ts, ahora) {
  if (ts === undefined || ts === null) return ahora;
  if (typeof ts === "number" && Number.isFinite(ts)) return Math.round(ts * 1000);
  if (typeof ts === "string") {
    const t = Date.parse(ts);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

/** Saca la lista de lecturas del cuerpo: una suelta o un lote. */
export function extraerLecturas(cuerpo) {
  return Array.isArray(cuerpo.lecturas)
    ? cuerpo.lecturas
    : [{ ts: cuerpo.ts, temperatura_c: cuerpo.temperatura_c }];
}

/**
 * Valida las lecturas de una petición ya autenticada.
 * Devuelve { error } si el lote es inválido como un todo (→ 400),
 * o { filas: [{ t, temp }], rechazadas: [{ indice, motivo }] }.
 */
export function validarLecturas(cuerpo, ahora) {
  const entrada = extraerLecturas(cuerpo);
  if (entrada.length === 0 || entrada.length > MAX_LECTURAS) {
    return { error: "Envía entre 1 y " + MAX_LECTURAS + " lecturas." };
  }

  const filas = [];
  const rechazadas = [];
  entrada.forEach((l, indice) => {
    const t = parsearTiempo(l?.ts, ahora);
    const temp = l?.temperatura_c === null || l?.temperatura_c === "" ? NaN : Number(l?.temperatura_c);
    if (t === null) return rechazadas.push({ indice, motivo: "ts inválido" });
    if (t > ahora + MAX_ADELANTO_MS) return rechazadas.push({ indice, motivo: "ts en el futuro" });
    if (t < ahora - MAX_ATRASO_MS) return rechazadas.push({ indice, motivo: "ts demasiado antiguo" });
    if (!Number.isFinite(temp) || temp < TEMP_MIN || temp > TEMP_MAX) {
      return rechazadas.push({ indice, motivo: "temperatura fuera de rango (posible sonda desconectada)" });
    }
    filas.push({ t, temp: Math.round(temp * 100) / 100 });
  });
  return { filas, rechazadas };
}

/**
 * Agrega lecturas nuevas a una serie ordenada, ignorando las repetidas
 * (misma hora). Reenviar un lote es seguro. Devuelve cuántas se agregaron.
 * Modifica `serie` en el lugar.
 */
export function agregarSinDuplicar(serie, nuevas) {
  const existentes = new Set(serie.map((l) => l.t));
  let agregadas = 0;
  for (const l of nuevas) {
    if (existentes.has(l.t)) continue;
    existentes.add(l.t);
    serie.push(l);
    agregadas++;
  }
  if (agregadas) serie.sort((a, b) => a.t - b.t);
  return agregadas;
}

/* ---------- Señal simulada de una sonda ----------
   La usa el simulador del ESP32. Está aquí (y no en el simulador) para
   poder probarla. Devuelve °C; "estado" describe el escenario del nodo. */

export const ESCENARIOS = {
  normal: "Funcionamiento normal",
  falla: "Falla de frío: la temperatura sube sin parar",
  puerta: "Puerta abierta: pico de ~10 min que no debe alarmar",
  sonda: "Sonda desconectada: la DS18B20 devuelve −127 °C",
  corte: "Sin internet: el nodo guarda en búfer y envía al volver"
};

/** Lecturas que la DS18B20 da cuando algo anda mal y nunca deben enviarse. */
export function lecturaValidaDS18B20(temp) {
  return Number.isFinite(temp) && temp !== -127 && temp !== 85 && temp > -55 && temp < 125;
}

/** Promedio de las muestras válidas (el firmware lee 3 y promedia). null si ninguna sirve. */
export function promedioMuestras(muestras) {
  const validas = muestras.filter(lecturaValidaDS18B20);
  if (!validas.length) return null;
  return Math.round((validas.reduce((s, v) => s + v, 0) / validas.length) * 100) / 100;
}
