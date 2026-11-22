/* =========================================================
   Refrigeración RZ — Simulador de nodos ESP32 + DS18B20
   Ejecutar:  npm run simulador         una lectura cada 5 min (como el ESP32)
              npm run simulador:rapido  una lectura cada 10 s (para demostraciones)
   (con el servidor local corriendo)

   Se hace pasar por los 2 nodos de Carnicería Puriscaleña y envía
   lecturas con el MISMO contrato que usará el firmware real
   (docs/esp32-api.md). Sirve para probar todo el flujo
   sensor → red → servidor → portal antes de tener el hardware.

   Imita la lógica del firmware:
   - Lee la sonda 3 veces y promedia; descarta −127 °C (sonda
     desconectada) y 85 °C (valor de encendido).
   - Guarda las lecturas en un búfer de hasta 288 (24 h con una lectura
     cada 5 min) si no hay internet, y las envía en lote al volver.
   - 200/201 → borra del búfer; 400/422 → descarta; 401 → espera;
     5xx o sin red → reintenta con espera creciente.

   Opciones:
     --url <base>        Servidor (por defecto http://localhost:8080).
                         Para Supabase: https://TU-PROYECTO.supabase.co
     --apikey <clave>    Solo para Supabase: la clave pública (anon/publishable).
     --token <id=token>  Token de un nodo (se puede repetir). En Supabase los
                         tokens están en la tabla "simulador".
     --intervalo <seg>   Segundos entre lecturas (por defecto 300 = 5 min,
                         igual que el ESP32 real; 10 en el modo rápido).
     --historial <horas> Antes de empezar, envía en lote las últimas N horas
                         con una lectura cada 5 min (por defecto 24; 0 = nada).
     --nodo <device_id>  Simula solo ese nodo (se puede repetir).

   Teclas mientras corre:
     1 2    elegir nodo        n  normal          f  falla de frío
     p      puerta abierta     s  sonda desconectada
     c      cortar / volver internet              q  salir
   ========================================================= */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import readline from "node:readline";
import { promedioMuestras, ESCENARIOS, MAX_LECTURAS } from "../servidor/ingesta.js";
import { INTERVALO_LECTURA_MIN } from "../js/portal/rules.js";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const MIN = 60 * 1000;
const PASO_HISTORIAL = INTERVALO_LECTURA_MIN * MIN; // igual que el sensor real

/* ---------- Opciones ---------- */
function opciones(argv) {
  const o = { url: "http://localhost:8080", apikey: "", tokens: {}, intervalo: INTERVALO_LECTURA_MIN * 60, historial: 24, nodos: [] };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i + 1];
    if (argv[i] === "--url") { o.url = v; i++; }
    else if (argv[i] === "--apikey") { o.apikey = v; i++; }
    else if (argv[i] === "--token") { const [id, ...t] = String(v).split("="); o.tokens[id] = t.join("="); i++; }
    else if (argv[i] === "--intervalo") { o.intervalo = Number(v); i++; }
    else if (argv[i] === "--historial") { o.historial = Number(v); i++; }
    else if (argv[i] === "--nodo") { o.nodos.push(v); i++; }
    else if (argv[i] === "--help" || argv[i] === "-h") { o.ayuda = true; }
  }
  if (!(o.intervalo >= 1)) throw new Error("--intervalo debe ser 1 segundo o más.");
  if (!(o.historial >= 0)) throw new Error("--historial debe ser 0 o más horas.");
  o.url = o.url.replace(/\/$/, "");
  return o;
}

const op = opciones(process.argv.slice(2));
if (op.ayuda) {
  const fuente = await readFile(fileURLToPath(import.meta.url), "utf8");
  console.log(fuente.split("*/")[0].replace("/*", ""));
  process.exit(0);
}
// Misma dirección en el servidor local y en Supabase (función SQL "ingesta")
const URL_INGESTA = op.url + "/rest/v1/rpc/ingesta";

/* ---------- Nodos ---------- */
// Cómo se comporta cada equipo (solo para simular la física)
const FISICA = {
  "rz-0001": { base: -19.2, amplitud: 1.2, periodoMin: 60, puerta: 9.0 },
  "rz-0002": { base: -19.6, amplitud: 1.0, periodoMin: 50, puerta: 9.5 }
};

const config = JSON.parse(await readFile(path.join(AQUI, "..", "servidor", "equipos-local.json"), "utf8"));
const nodos = config.equipos
  .filter((eq) => !op.nodos.length || op.nodos.includes(eq.device_id))
  .map((eq) => ({
    deviceId: eq.device_id,
    token: op.tokens[eq.device_id] || eq.token,
    nombre: eq.nombre,
    fisica: FISICA[eq.device_id] || { base: 4, amplitud: 1, periodoMin: 45, puerta: 5 },
    escenario: "normal",
    escenarioDesde: Date.now(),
    tempFalla: null,        // temperatura al iniciar la falla
    sinInternet: false,
    bufer: [],              // lecturas pendientes de enviar
    esperaHasta: 0,         // no enviar antes de esta hora (reintentos / 401)
    reintento: 0,
    ultima: null,
    ultimoEnvio: "—"
  }));
if (!nodos.length) {
  console.error("No hay nodos con esos device_id. Disponibles: " + config.equipos.map((e) => e.device_id).join(", "));
  process.exit(1);
}

/* ---------- La sonda DS18B20 (simulada) ---------- */
const ruido = () => (Math.random() - 0.5) * 0.3;

function temperaturaReal(nodo, t) {
  const f = nodo.fisica;
  // Ciclo del compresor: sube despacio y baja cuando arranca
  const fase = ((t / MIN) % f.periodoMin) / f.periodoMin;
  const ciclo = fase < 0.7 ? (fase / 0.7) : (1 - (fase - 0.7) / 0.3);
  let temp = f.base + (ciclo - 0.5) * f.amplitud;

  const transcurridoMin = (t - nodo.escenarioDesde) / MIN;
  if (nodo.escenario === "falla") {
    // El equipo deja de enfriar: sube ~0,35 °C/min hacia la temperatura ambiente
    const inicio = nodo.tempFalla ?? temp;
    temp = Math.min(26, inicio + 0.35 * transcurridoMin);
  } else if (nodo.escenario === "puerta") {
    // Pico durante 10 min, luego vuelve a lo normal solo
    if (transcurridoMin <= 10) temp += f.puerta * Math.sin(Math.PI * Math.min(1, transcurridoMin / 10));
    else cambiarEscenario(nodo, "normal", false);
  }
  return temp;
}

/** Lo que haría el firmware: 3 muestras, filtrar valores imposibles, promediar. */
function leerSonda(nodo, t) {
  if (nodo.escenario === "sonda") return promedioMuestras([-127, -127, -127]);
  const real = temperaturaReal(nodo, t);
  return promedioMuestras([real + ruido(), real + ruido(), real + ruido()]);
}

function cambiarEscenario(nodo, escenario, avisar = true) {
  if (escenario === "falla") nodo.tempFalla = nodo.ultima ?? temperaturaReal(nodo, Date.now());
  nodo.escenario = escenario;
  nodo.escenarioDesde = Date.now();
  if (avisar) mensaje(nodo.deviceId + " → " + ESCENARIOS[escenario]);
}

/* ---------- Envío (igual que el firmware) ---------- */
async function enviar(nodo, lecturas) {
  const cuerpo = lecturas.length === 1
    ? { device_id: nodo.deviceId, ...lecturas[0] }
    : { device_id: nodo.deviceId, lecturas };
  const res = await fetch(URL_INGESTA, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Device-Token": nodo.token,
      ...(op.apikey ? { apikey: op.apikey } : {}),
      // La clave "anon" antigua de Supabase (empieza con eyJ) también va como Bearer
      ...(op.apikey.startsWith("eyJ") ? { Authorization: "Bearer " + op.apikey } : {})
    },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(10000)
  });
  return { estado: res.status, cuerpo: await res.json().catch(() => ({})) };
}

async function vaciarBufer(nodo) {
  if (nodo.enviando || nodo.sinInternet || !nodo.bufer.length || Date.now() < nodo.esperaHasta) return;
  nodo.enviando = true; // un solo envío a la vez por nodo, como en el firmware
  try {
    await intentarEnvio(nodo);
  } finally {
    nodo.enviando = false;
  }
  if (nodo.bufer.length && !nodo.esperaHasta) return vaciarBufer(nodo); // quedan más lotes
}

async function intentarEnvio(nodo) {
  const lote = nodo.bufer.slice(0, MAX_LECTURAS);
  try {
    const { estado, cuerpo } = await enviar(nodo, lote);
    if (estado === 200 || estado === 201 || estado === 400 || estado === 422) {
      nodo.bufer.splice(0, lote.length); // enviadas o imposibles de enviar: fuera del búfer
      nodo.reintento = 0;
      nodo.esperaHasta = 0;
      nodo.ultimoEnvio = estado === 200 || estado === 201
        ? estado + " · " + cuerpo.aceptadas + (cuerpo.aceptadas === 1 ? " lectura" : " lecturas")
        : estado + " · " + (cuerpo.error || cuerpo.message || "rechazadas");
    } else if (estado === 401) {
      nodo.esperaHasta = Date.now() + 30 * MIN;
      nodo.ultimoEnvio = "401 · token rechazado, espera 30 min";
    } else {
      throw new Error("HTTP " + estado);
    }
  } catch (e) {
    // Sin servidor o error 5xx: conservar y reintentar con espera creciente (máx. 5 min)
    const espera = Math.min(5 * MIN, 1000 * 2 ** nodo.reintento);
    nodo.reintento++;
    nodo.esperaHasta = Date.now() + espera;
    nodo.ultimoEnvio = "sin respuesta (" + (e.cause?.code || e.message) + "), reintento en " + Math.round(espera / 1000) + " s";
  }
}

function medir(nodo, t = Date.now()) {
  const temp = leerSonda(nodo, t);
  nodo.ultima = temp;
  if (temp === null) return; // sonda desconectada: no hay nada que enviar (el servidor detectará el silencio)
  nodo.bufer.push({ ts: Math.floor(t / 1000), temperatura_c: temp });
  if (nodo.bufer.length > MAX_LECTURAS) nodo.bufer.shift(); // búfer circular: se pierde la más vieja
}

/* ---------- Historial inicial ---------- */
async function enviarHistorial() {
  if (!op.historial) return;
  const fin = Math.floor(Date.now() / PASO_HISTORIAL) * PASO_HISTORIAL - PASO_HISTORIAL;
  const inicio = fin - op.historial * 60 * MIN;
  console.log("Enviando historial de " + op.historial + " h (una lectura cada " + INTERVALO_LECTURA_MIN + " min)…");
  for (const nodo of nodos) {
    const desde = nodo.escenarioDesde;
    nodo.escenarioDesde = inicio;
    for (let t = inicio + PASO_HISTORIAL; t <= fin; t += PASO_HISTORIAL) {
      const temp = promedioMuestras([temperaturaReal(nodo, t) + ruido()]);
      nodo.bufer.push({ ts: Math.floor(t / 1000), temperatura_c: temp });
      if (nodo.bufer.length >= MAX_LECTURAS) await vaciarBufer(nodo);
    }
    nodo.escenarioDesde = desde;
    await vaciarBufer(nodo);
    console.log("  " + nodo.deviceId + ": " + nodo.ultimoEnvio);
  }
}

/* ---------- Pantalla ---------- */
let seleccionado = 0;
let ultimoMensaje = "";
const interactivo = process.stdin.isTTY && process.stdout.isTTY;

function mensaje(texto) {
  ultimoMensaje = new Date().toLocaleTimeString("es-CR") + "  " + texto;
  if (!interactivo) console.log(ultimoMensaje);
}

const fmt = (t) => (t === null ? "  —   " : (t < 0 ? "−" : " ") + Math.abs(t).toFixed(2).replace(".", ",") + " °C").padStart(9);

function pintar() {
  if (!interactivo) return;
  const lineas = [
    "Refrigeración RZ — simulador de nodos ESP32 + DS18B20",
    "Enviando a: " + URL_INGESTA + "   ·   " + textoIntervalo() + "   ·   próxima lectura en " + Math.max(0, Math.round((proximaLectura - Date.now()) / 1000)) + " s",
    "",
    "   Nodo        Equipo                    Temp.      Escenario      Búfer  Último envío"
  ];
  nodos.forEach((n, i) => {
    lineas.push(
      (i === seleccionado ? " ▶ " : "   ") +
      n.deviceId.padEnd(12) + n.nombre.slice(0, 24).padEnd(26) + fmt(n.ultima) + "  " +
      (n.sinInternet ? "SIN INTERNET" : n.escenario).padEnd(14) + String(n.bufer.length).padStart(5) + "  " + n.ultimoEnvio
    );
  });
  lineas.push("", "Teclas: [1-" + nodos.length + "] nodo  [n]ormal  [f]alla  [p]uerta  [s]onda desconectada  [c]orte de internet  [q] salir");
  lineas.push(ultimoMensaje);
  process.stdout.write("\x1b[H\x1b[2J" + lineas.join("\n") + "\n");
}

function teclado() {
  if (!interactivo) return;
  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.on("keypress", (_, tecla) => {
    const k = tecla?.name ?? _;
    const nodo = nodos[seleccionado];
    if (k === "q" || (tecla?.ctrl && k === "c")) salir();
    else if (/^[1-9]$/.test(k) && Number(k) <= nodos.length) seleccionado = Number(k) - 1;
    else if (k === "n") cambiarEscenario(nodo, "normal");
    else if (k === "f") cambiarEscenario(nodo, "falla");
    else if (k === "p") cambiarEscenario(nodo, "puerta");
    else if (k === "s") cambiarEscenario(nodo, "sonda");
    else if (k === "c") {
      nodo.sinInternet = !nodo.sinInternet;
      mensaje(nodo.deviceId + (nodo.sinInternet
        ? " → sin internet: sigue midiendo y guarda en el búfer"
        : " → volvió internet: envía el búfer en lote"));
      if (!nodo.sinInternet) { nodo.esperaHasta = 0; vaciarBufer(nodo).then(pintar); }
    }
    pintar();
  });
}

function salir() {
  if (interactivo) process.stdin.setRawMode(false);
  console.log("\nSimulador detenido.");
  process.exit(0);
}
process.on("SIGINT", salir);

/* ---------- Ciclo principal ---------- */
let proximaLectura = Date.now();
const textoIntervalo = () => (op.intervalo % 60 === 0 ? "cada " + op.intervalo / 60 + " min" : "cada " + op.intervalo + " s (modo rápido)");

async function ciclo() {
  proximaLectura = Date.now() + op.intervalo * 1000;
  await Promise.all(nodos.map(async (n) => {
    medir(n);
    await vaciarBufer(n);
  }));
  pintar();
}

await enviarHistorial();
teclado();
await ciclo();
setInterval(ciclo, op.intervalo * 1000);
setInterval(() => Promise.all(nodos.map(vaciarBufer)).then(pintar), 1000); // reintentos pendientes y cuenta regresiva
