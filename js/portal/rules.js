/* =========================================================
   Refrigeración RZ — Reglas de temperatura y alarmas
   Funciones PURAS: no tocan el DOM, la red ni el reloj.
   Todo lo que necesitan (lecturas, equipo, "ahora") entra por
   parámetro, para poder probarlas y reutilizarlas en el servidor
   (Edge Function evaluar-alarmas).

   Formato de una lectura: { t: <ms epoch>, temp: <°C> }
   Las lecturas deben venir ordenadas por t ascendente.
   ========================================================= */

const MINUTO = 60 * 1000;

/* ---------- Perfiles precargados ----------
   Basados en el Decreto 29588-MAG-S y la Guía SENASA DIPOA-PG-002-IN-001.
   El umbral dispara la alarma; la meta es el valor al que se aspira.
   Pollo y pescado: la norma fija la meta; el umbral de 7 °C es un
   valor inicial editable por equipo. */
export const PERFILES = {
  "res-cerdo": { nombre: "Res, cerdo, vísceras y embutidos", tipo: "refrigeracion", umbral_alarma: 7, meta: 5 },
  camara: { nombre: "Cámara fría de establecimiento", tipo: "refrigeracion", umbral_alarma: 7, meta: 5 },
  pollo: { nombre: "Pollo", tipo: "refrigeracion", umbral_alarma: 7, meta: 4.4 },
  pescado: { nombre: "Pescado", tipo: "refrigeracion", umbral_alarma: 7, meta: 4 },
  congelado: { nombre: "Congelación", tipo: "congelacion", umbral_alarma: -12, meta: -18 }
};

export const TIPOS = {
  refrigeracion: "Refrigeración",
  congelacion: "Congelación"
};

/* Cada nodo mide y envía una lectura cada 5 min. Con ese intervalo:
   - 15 min de persistencia = 4 lecturas seguidas sobre el umbral.
     Un pico corto (puerta abierta) no alarma.
   - 15 min sin datos = 3 lecturas perdidas seguidas. */
export const INTERVALO_LECTURA_MIN = 5;

export const VALORES_POR_DEFECTO = {
  min_persistencia: 15, // minutos fuera de rango antes de alarmar
  min_sin_datos: 15     // minutos sin lecturas (3 lecturas perdidas)
};

/* ---------- Modo presentación ----------
   Mientras equipo.presentacion_hasta (ms) esté en el futuro, las mismas
   reglas usan tiempos cortos para que una falla se vea en ~1 min durante
   una exposición. Lo activa el simulador visual al enviar lecturas con
   "presentacion": true; se apaga solo a los 5 min de no recibirlas. */
export const REGLAS_PRESENTACION = { min_persistencia: 1, min_sin_datos: 1 };

/** Configuración de reglas vigente para el equipo en el instante "ahora". */
export function reglasVigentes(equipo, ahora) {
  if (equipo.presentacion_hasta && ahora < equipo.presentacion_hasta) {
    return { ...equipo, ...REGLAS_PRESENTACION, en_presentacion: true };
  }
  return equipo;
}

/* ---------- Equipo apagado (mantenimiento o falla) ----------
   equipo.pausas = [{ inicio, fin (null = sigue apagado), motivo }] en ms.
   Mientras está apagado no se guardan lecturas ni hay alarmas, y ese
   tiempo NO cuenta como "sin datos": el faltante está justificado. */
export function pausaActiva(equipo, ahora) {
  return (equipo.pausas || []).find((p) => p.inicio <= ahora && (p.fin === null || p.fin > ahora)) || null;
}

/** ¿Algún período apagado se cruza con el intervalo [a, b]? */
function cruzaPausa(equipo, a, b) {
  return (equipo.pausas || []).some((p) => p.inicio < b && (p.fin === null || p.fin > a));
}

/** Crea la configuración de un equipo a partir de un perfil, con ajustes opcionales. */
export function equipoDesdePerfil(perfil, ajustes = {}) {
  const base = PERFILES[perfil];
  if (!base) throw new Error("Perfil desconocido: " + perfil);
  return {
    perfil,
    tipo: base.tipo,
    umbral_alarma: base.umbral_alarma,
    meta: base.meta,
    ...VALORES_POR_DEFECTO,
    ...ajustes
  };
}

/* ---------- Excursiones sobre el umbral ----------
   Devuelve TODOS los tramos con lecturas seguidas sobre el umbral,
   duren lo que duren. Cada tramo indica si alcanzó a ser alarma.
   Un pico corto (p. ej. puerta abierta) aparece con alarma: false. */
export function excursiones(equipo, lecturas) {
  const persistencia = equipo.min_persistencia * MINUTO;
  const tramos = [];
  let actual = null;

  for (const l of lecturas) {
    if (l.temp > equipo.umbral_alarma) {
      if (!actual) actual = { inicio: l.t, ultimo: l.t, valorMax: l.temp };
      actual.ultimo = l.t;
      if (l.temp > actual.valorMax) actual.valorMax = l.temp;
    } else if (actual) {
      // El tramo termina con la primera lectura de vuelta en rango
      tramos.push(cerrarTramo(actual, l.t, persistencia));
      actual = null;
    }
  }
  if (actual) tramos.push(cerrarTramo(actual, null, persistencia));
  return tramos;
}

function cerrarTramo(tramo, fin, persistencia) {
  // La persistencia se mide con datos reales: de la primera a la última
  // lectura fuera de rango. 15 min = 4 lecturas seguidas cada 5 min.
  const duracionMedida = tramo.ultimo - tramo.inicio;
  return {
    inicio: tramo.inicio,
    ultimo: tramo.ultimo, // última lectura fuera de rango
    fin,
    valorMax: tramo.valorMax,
    alarma: duracionMedida >= persistencia
  };
}

/* ---------- Detección de alarmas ----------
   Devuelve episodios { tipo, inicio, fin, valorMax }:
   - "temperatura_alta": tramo sobre el umbral que persistió.
   - "sin_datos": hueco entre lecturas, o entre la última lectura y
     "ahora", mayor que min_sin_datos. El silencio también avisa.
   fin === null significa que la condición sigue ocurriendo. */
export function detectarAlarmas(equipo, lecturas, ahora) {
  equipo = reglasVigentes(equipo, ahora);
  const silencio = equipo.min_sin_datos * MINUTO;
  const episodios = [];

  for (const tramo of excursiones(equipo, lecturas)) {
    if (tramo.alarma) {
      episodios.push({ tipo: "temperatura_alta", inicio: tramo.inicio, fin: tramo.fin, valorMax: tramo.valorMax });
    }
  }

  for (let i = 1; i < lecturas.length; i++) {
    // Un hueco por equipo apagado no es "sin datos"
    if (lecturas[i].t - lecturas[i - 1].t > silencio && !cruzaPausa(equipo, lecturas[i - 1].t, lecturas[i].t)) {
      episodios.push({ tipo: "sin_datos", inicio: lecturas[i - 1].t, fin: lecturas[i].t, valorMax: null });
    }
  }

  // Apagado ahora: ninguna alarma queda abierta (se cierran al apagar)
  const pausa = pausaActiva(equipo, ahora);
  if (pausa) {
    for (const e of episodios) if (e.fin === null || e.fin > pausa.inicio) e.fin = Math.max(e.inicio ?? pausa.inicio, pausa.inicio);
    return episodios.sort((a, b) => (a.inicio ?? 0) - (b.inicio ?? 0));
  }

  // El silencio se cuenta desde la última lectura o desde que se volvió a encender
  const ultima = lecturas[lecturas.length - 1];
  const encendido = Math.max(0, ...(equipo.pausas || []).filter((p) => p.fin !== null && p.fin <= ahora).map((p) => p.fin));
  const referencia = Math.max(ultima ? ultima.t : 0, encendido);
  if (!referencia) {
    episodios.push({ tipo: "sin_datos", inicio: null, fin: null, valorMax: null });
  } else if (ahora - referencia > silencio) {
    episodios.push({ tipo: "sin_datos", inicio: referencia, fin: null, valorMax: null });
  }

  return episodios.sort((a, b) => (a.inicio ?? 0) - (b.inicio ?? 0));
}

/* ---------- Estado actual de un equipo ----------
   Prioridad: sin_datos > alerta > ok.
   - sobreMeta: la última lectura está por encima de la meta (informativo).
   - vigilando: la última lectura pasó el umbral pero aún no persiste
     lo suficiente para ser alarma. */
export function estadoEquipo(equipo, lecturas, ahora) {
  equipo = reglasVigentes(equipo, ahora);
  const ultima = lecturas[lecturas.length - 1] || null;
  const pausa = pausaActiva(equipo, ahora);
  if (pausa) return { estado: "pausa", ultima, pausa, sobreMeta: false, vigilando: false };
  const encendido = Math.max(0, ...(equipo.pausas || []).filter((p) => p.fin !== null && p.fin <= ahora).map((p) => p.fin));
  if (!ultima ? !encendido || ahora - encendido > equipo.min_sin_datos * MINUTO
      : ahora - Math.max(ultima.t, encendido) > equipo.min_sin_datos * MINUTO) {
    return { estado: "sin_datos", ultima, sobreMeta: false, vigilando: false };
  }
  const abierta = detectarAlarmas(equipo, lecturas, ahora)
    .some((e) => e.tipo === "temperatura_alta" && e.fin === null);
  return {
    estado: abierta ? "alerta" : "ok",
    ultima,
    sobreMeta: ultima.temp > equipo.meta,
    vigilando: !abierta && ultima.temp > equipo.umbral_alarma
  };
}

/* ---------- Ciclo de vida de una alarma ----------
   activa → reconocida (alguien la marcó como revisada; deja de avisar)
   → resuelta (la condición terminó). */
export function estadoAlarma(episodio, revisada) {
  if (episodio.fin !== null) return "resuelta";
  return revisada ? "reconocida" : "activa";
}

/** Solo las alarmas activas (no revisadas ni resueltas) generan avisos. */
export function debeNotificar(alarma) {
  return alarma.estado === "activa";
}
