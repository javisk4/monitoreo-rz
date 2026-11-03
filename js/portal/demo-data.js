/* =========================================================
   Refrigeración RZ — Proveedor de datos del MODO DEMO
   Genera en el navegador 30 días de lecturas cada 5 minutos para
   "Carnicería Demo". Implementa la misma interfaz que
   data-supabase.js (ver data.js).

   Las lecturas son DETERMINISTAS: cada valor sale de su franja de
   5 min y de una semilla por equipo, así que se ven iguales en todas
   las páginas y recargas. Los eventos se ubican respecto a la "época"
   del demo (el momento en que se entró por primera vez), que se
   reinicia con "Restablecer demo".

   NOTA: en producción la detección de alarmas (incluida "sin datos")
   corre en el servidor cada 5 min. Aquí se simula en el navegador
   con las mismas funciones de rules.js.
   ========================================================= */

import { detectarAlarmas, estadoAlarma } from "./rules.js";
import { inicioDiaCR, horaDelDiaCR } from "./format.js";
import { resumenDiario } from "./stats.js";

const MIN = 60 * 1000;
const PASO = 5 * MIN;
const HORA = 60 * MIN;
const DIA = 24 * HORA;
const DIAS_HISTORIAL = 30;
const DESFASE_CR_H = -6; // Costa Rica: UTC−6 todo el año (sin horario de verano)

export const DEMO_EMAIL = "demo@refrigeracionrz.cr";

const CLAVES = {
  sesion: "rz-portal-sesion",
  epoca: "rz-demo-epoca",
  revisadas: "rz-demo-revisadas",
  simulacion: "rz-demo-simulacion"
};

const COMERCIO = {
  id: "demo-carniceria",
  nombre: "Carnicería Demo",
  tipo: "Carnicería",
  provincia: "San José",
  telefono_contacto: null
};

/* Equipos del demo. "sim" solo lo usa el generador; no sale de este módulo. */
const EQUIPOS = [
  {
    id: "camara-res", nombre: "Cámara fría de res", tipo: "refrigeracion", perfil: "res-cerdo",
    umbral_alarma: 7, meta: 5, min_persistencia: 15, min_sin_datos: 15, device_id: "rz-demo-01", activo: true,
    sim: { base: 3.4, amplitud: 0.9, periodoMin: 40, semilla: 11, diurno: 0, apagonSubida: 5.2, recuperacion: 0.04 }
  },
  {
    id: "congelador-1", nombre: "Congelador 1", tipo: "congelacion", perfil: "congelado",
    umbral_alarma: -12, meta: -18, min_persistencia: 15, min_sin_datos: 15, device_id: "rz-demo-02", activo: true,
    sim: { base: -19.2, amplitud: 1.2, periodoMin: 60, semilla: 23, diurno: 0, apagonSubida: 5.0, recuperacion: 0.06 }
  },
  {
    id: "vitrina", nombre: "Vitrina de exhibición", tipo: "refrigeracion", perfil: "res-cerdo",
    umbral_alarma: 7, meta: 5, min_persistencia: 15, min_sin_datos: 15, device_id: "rz-demo-03", activo: true,
    sim: { base: 3.9, amplitud: 0.8, periodoMin: 36, semilla: 37, diurno: 0.5, apagonSubida: 2.2, recuperacion: 0.05 }
  }
];

/* ---------- Almacenamiento local (tolerante a fallos) ---------- */
function leer(clave, porDefecto) {
  try {
    const v = localStorage.getItem(clave);
    return v === null ? porDefecto : JSON.parse(v);
  } catch (e) {
    return porDefecto;
  }
}
function guardar(clave, valor) {
  try { localStorage.setItem(clave, JSON.stringify(valor)); } catch (e) { /* modo privado */ }
}
function borrar(clave) {
  try { localStorage.removeItem(clave); } catch (e) { /* modo privado */ }
}

const alinear = (t) => Math.floor(t / PASO) * PASO;

function epoca() {
  let e = leer(CLAVES.epoca, null);
  if (!e) {
    e = alinear(Date.now());
    guardar(CLAVES.epoca, e);
  }
  return e;
}

/* ---------- Eventos del escenario ---------- */
function eventos() {
  const e = epoca();
  const nocheApagon = inicioDiaCR(e - 3 * DIA);
  return {
    epoca: e,
    // 1. Apagón nocturno hace 3 noches, 1:10 a 3:40 a. m., todos los equipos
    apagon: { desde: horaDelDiaCR(nocheApagon, 1, 10), hasta: horaDelDiaCR(nocheApagon, 3, 40) },
    // 2. Puerta abierta ayer a las 11:20 a. m. en la vitrina (10 min, no alarma)
    puerta: horaDelDiaCR(e - DIA, 11, 20),
    // 3. Falla real del Congelador 1, iniciada 2 h antes de entrar al demo
    falla: alinear(e - 2 * HORA),
    // Simulaciones en vivo (panel "Simular")
    sim: leer(CLAVES.simulacion, {})
  };
}

/* ---------- Generador de señal ---------- */
// Hash entero → número en [0, 1): ruido reproducible por franja
function hash01(a, b) {
  let h = Math.imul(a, 374761393) + Math.imul(b, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function horaCR(t) {
  return ((Math.floor(t / HORA) + DESFASE_CR_H) % 24 + 24) % 24;
}

// Temperatura "sana" del equipo: base + ciclo del compresor + ruido
function senalNormal(eq, t) {
  const s = eq.sim;
  const fase = (((t / MIN) + s.semilla * 7) % s.periodoMin) / s.periodoMin;
  // Compresor apagado: sube lento (70 % del ciclo); encendido: baja rápido (30 %)
  const onda = fase < 0.7 ? fase / 0.7 : 1 - (fase - 0.7) / 0.3;
  const ruido = (hash01(s.semilla, Math.round(t / PASO)) - 0.5) * 0.3;
  let v = s.base + (onda - 0.5) * s.amplitud + ruido;
  const h = horaCR(t);
  if (s.diurno && h >= 7 && h < 19) v += s.diurno; // más aperturas de día
  return v;
}

// Pico de puerta abierta: 3 lecturas sobre el umbral (10 min) y una de bajada
const PICO_PUERTA = [4.7, 5.2, 4.3, 1.4];
function picoPuerta(t, desde) {
  if (desde === undefined || desde === null) return 0;
  const i = Math.round((t - desde) / PASO);
  return i >= 0 && i < PICO_PUERTA.length ? PICO_PUERTA[i] : 0;
}

/** Lectura simulada en el instante t, o null si no hubo dato. */
function valorEn(eq, t, ev) {
  // Sin datos: apagón y "corte de señal" simulado
  if (t >= ev.apagon.desde && t < ev.apagon.hasta) return null;
  if (eq.id === "congelador-1" && ev.sim.corteDesde && t >= ev.sim.corteDesde) return null;

  let v = senalNormal(eq, t);

  // Después del apagón: el equipo vuelve con temperatura alta y se recupera
  if (t >= ev.apagon.hasta) {
    const min = (t - ev.apagon.hasta) / MIN;
    v += Math.max(0, eq.sim.apagonSubida - eq.sim.recuperacion * min);
  }

  if (eq.id === "vitrina") {
    v += picoPuerta(t, ev.puerta);
    v += picoPuerta(t, ev.sim.puertaDesde);
  }

  // Falla real: el congelador pierde frío y se acerca a −8 °C
  if (eq.id === "congelador-1" && t >= ev.falla) {
    const min = (t - ev.falla) / MIN;
    v += (-8 - eq.sim.base) * (1 - Math.exp(-min / 60));
  }
  return v;
}

/* ---------- Caché de lecturas (30 días × 3 equipos) ---------- */
let cache = { clave: null, porEquipo: new Map() };

function todasLasLecturas(ahora = Date.now()) {
  const ev = eventos();
  const fin = alinear(ahora);
  const clave = ev.epoca + "|" + JSON.stringify(ev.sim) + "|" + fin;
  if (cache.clave === clave) return cache.porEquipo;

  const inicio = fin - DIAS_HISTORIAL * DIA;
  const porEquipo = new Map();
  for (const eq of EQUIPOS) {
    const lecturas = [];
    for (let t = inicio; t <= fin; t += PASO) {
      const v = valorEn(eq, t, ev);
      if (v !== null) lecturas.push({ t, temp: Math.round(v * 100) / 100 });
    }
    porEquipo.set(eq.id, lecturas);
  }
  cache = { clave, porEquipo };
  return porEquipo;
}

function alarmasDe(eq, ahora) {
  const lecturas = todasLasLecturas(ahora).get(eq.id);
  const revisadas = leer(CLAVES.revisadas, {});
  return detectarAlarmas(eq, lecturas, ahora)
    .filter((e) => e.inicio !== null)
    .map((e) => {
      const id = eq.id + "|" + e.tipo + "|" + e.inicio;
      const r = revisadas[id];
      return {
        id,
        equipo_id: eq.id,
        tipo: e.tipo,
        inicio: e.inicio,
        fin: e.fin,
        valorMax: e.valorMax,
        estado: estadoAlarma(e, Boolean(r)),
        revisada_por: r ? r.por : null,
        revisada_en: r ? r.en : null
      };
    });
}

function equipoPublico(eq) {
  const { sim, ...publico } = eq;
  return publico;
}

function buscarEquipo(id) {
  const eq = EQUIPOS.find((e) => e.id === id);
  if (!eq) throw new Error("No encontramos ese equipo.");
  return eq;
}

// Aviso para que la página se refresque al cambiar la simulación
function avisarCambio() {
  window.dispatchEvent(new CustomEvent("rz-demo-cambio"));
}

/* ---------- Proveedor ---------- */
export function crearProveedorDemo() {
  return {
    modo: "demo",

    async getSession() {
      return leer(CLAVES.sesion, null);
    },

    async signIn(email, password) {
      if (String(email).trim().toLowerCase() === DEMO_EMAIL && password) return this.signInDemo();
      throw new Error("Correo o contraseña incorrectos. En el demo usa el botón «Entrar al demo».");
    },

    async signInDemo() {
      const sesion = { email: DEMO_EMAIL, userId: "demo", demo: true };
      guardar(CLAVES.sesion, sesion);
      epoca();
      return sesion;
    },

    async signOut() {
      borrar(CLAVES.sesion);
    },

    async resetPassword() {
      return { demo: true };
    },

    async getComercio() {
      return { ...COMERCIO };
    },

    async listEquipos() {
      return EQUIPOS.map(equipoPublico);
    },

    async getLecturas(equipoId, desde, hasta = Date.now()) {
      buscarEquipo(equipoId);
      return todasLasLecturas().get(equipoId).filter((l) => l.t >= desde && l.t <= hasta);
    },

    async listAlarmas({ equipoId = null, estados = null, desde = null } = {}) {
      const ahora = Date.now();
      return EQUIPOS
        .filter((eq) => !equipoId || eq.id === equipoId)
        .flatMap((eq) => alarmasDe(eq, ahora))
        .filter((a) => !estados || estados.includes(a.estado))
        .filter((a) => !desde || a.fin === null || a.inicio >= desde)
        .sort((a, b) => b.inicio - a.inicio);
    },

    async reconocerAlarma(alarmaId) {
      const revisadas = leer(CLAVES.revisadas, {});
      revisadas[alarmaId] = { por: DEMO_EMAIL, en: Date.now() };
      guardar(CLAVES.revisadas, revisadas);
    },

    async getBitacora(equipoId, desde, hasta = Date.now()) {
      const eq = buscarEquipo(equipoId);
      const lecturas = await this.getLecturas(equipoId, desde, hasta);
      const alarmas = alarmasDe(eq, Date.now());
      return resumenDiario(lecturas, eq, alarmas, desde, hasta);
    },

    /* "Tiempo real" simulado: revisa cada minuto si hay una franja nueva de
       5 min. Si no la hay, igual avisa (onLectura(null)) para que la vista
       actualice "hace X min". También reacciona al panel "Simular". */
    subscribe({ onLectura, onAlarma } = {}) {
      let franja = alinear(Date.now());
      const revisar = () => {
        const actual = alinear(Date.now());
        if (actual === franja) {
          if (onLectura) onLectura(null);
          return;
        }
        franja = actual;
        const porEquipo = todasLasLecturas();
        for (const eq of EQUIPOS) {
          const lecturas = porEquipo.get(eq.id);
          const ultima = lecturas[lecturas.length - 1];
          if (ultima && ultima.t === actual && onLectura) onLectura({ equipo_id: eq.id, ...ultima });
        }
        if (onAlarma) onAlarma();
      };
      const alCambiar = () => {
        if (onLectura) onLectura(null);
        if (onAlarma) onAlarma();
      };
      const temporizador = setInterval(revisar, 60 * 1000);
      window.addEventListener("rz-demo-cambio", alCambiar);
      window.addEventListener("storage", alCambiar); // otra pestaña cambió algo
      return () => {
        clearInterval(temporizador);
        window.removeEventListener("rz-demo-cambio", alCambiar);
        window.removeEventListener("storage", alCambiar);
      };
    },

    /* Controles del panel "Simular" (solo existen en modo demo) */
    simulacion: {
      estado() {
        return leer(CLAVES.simulacion, {});
      },
      // El nodo del Congelador 1 deja de reportar desde hace 20 min
      cortarSenal() {
        guardar(CLAVES.simulacion, { ...leer(CLAVES.simulacion, {}), corteDesde: alinear(Date.now()) - 20 * MIN });
        avisarCambio();
      },
      // La puerta de la vitrina quedó abierta hace 10 min (pico que no alarma)
      abrirPuerta() {
        guardar(CLAVES.simulacion, { ...leer(CLAVES.simulacion, {}), puertaDesde: alinear(Date.now()) - 10 * MIN });
        avisarCambio();
      },
      // Vuelve al escenario inicial: borra simulaciones, revisiones y reinicia la época
      restablecer() {
        borrar(CLAVES.simulacion);
        borrar(CLAVES.revisadas);
        guardar(CLAVES.epoca, alinear(Date.now()));
        avisarCambio();
      }
    }
  };
}
