/* =========================================================
   Refrigeración RZ — Servidor LOCAL de laboratorio
   Ejecutar:  npm run servidor     (o: node servidor/servidor-local.js)

   Hace en su computadora lo mismo que Supabase hará en la nube:
   1. Recibe las lecturas de los nodos ESP32 (o del simulador) en
      POST /rest/v1/rpc/ingesta, con el MISMO contrato de docs/esp32-api.md.
   2. Las guarda (servidor/datos/lecturas.json) y evalúa las alarmas
      cada minuto con las mismas reglas del portal (js/portal/rules.js).
   3. Sirve el portal y le avisa en tiempo real (Server-Sent Events).

   El portal servido desde aquí entra solo en modo "local".
   Un ESP32 real conectado al mismo Wi-Fi puede enviar a
   http://<IP de esta PC>:8080/rest/v1/rpc/ingesta.

   Sin dependencias: solo Node.js (18 o superior).
   ========================================================= */

import http from "node:http";
import os from "node:os";
import { createHash, timingSafeEqual } from "node:crypto";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { validarLecturas, agregarSinDuplicar, MAX_ATRASO_MS } from "./ingesta.js";
import { detectarAlarmas, estadoAlarma, pausaActiva } from "../js/portal/rules.js";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, "..");
const ARCHIVO_DATOS = path.join(AQUI, "datos", "lecturas.json");
const PUERTO = Number(process.env.PORT) || 8080;
const MAX_CUERPO = 64 * 1024;

const config = JSON.parse(await readFile(path.join(AQUI, "equipos-local.json"), "utf8"));
const sha256 = (texto) => createHash("sha256").update(String(texto)).digest();

// Se guarda solo el hash del token, igual que en la tabla "dispositivos"
const dispositivos = new Map(config.equipos.map((eq) => [eq.device_id, {
  equipo: eq,
  tokenHash: sha256(eq.token),
  ultimoContacto: null
}]));
// Lista pública de equipos (sin tokens), con el modo presentación vigente
const equiposPublicos = () => config.equipos.map(({ token, ...publico }) => publico);
const PRESENTACION_MS = 5 * 60 * 1000; // se apaga solo a los 5 min sin lecturas "presentacion"
const equipoPorId = new Map(config.equipos.map((eq) => [eq.id, eq]));

/* ---------- Almacenamiento ---------- */
let datos = { lecturas: {}, revisadas: {} };
let pendienteGuardar = false;

async function cargar() {
  try {
    datos = JSON.parse(await readFile(ARCHIVO_DATOS, "utf8"));
  } catch {
    datos = { lecturas: {}, revisadas: {} };
  }
  datos.lecturas ??= {};
  datos.revisadas ??= {};
  datos.pausas ??= {};
  for (const eq of config.equipos) {
    datos.lecturas[eq.id] ??= [];
    datos.pausas[eq.id] ??= [];
    eq.pausas = datos.pausas[eq.id]; // períodos apagados (las reglas los respetan)
  }
  purgar();
}

// Retención de 30 días, igual que en Supabase
function purgar() {
  const limite = Date.now() - MAX_ATRASO_MS;
  for (const id of Object.keys(datos.lecturas)) {
    datos.lecturas[id] = datos.lecturas[id].filter((l) => l.t >= limite);
  }
}

async function guardar() {
  if (!pendienteGuardar) return;
  pendienteGuardar = false;
  await mkdir(path.dirname(ARCHIVO_DATOS), { recursive: true });
  const temporal = ARCHIVO_DATOS + ".tmp";
  await writeFile(temporal, JSON.stringify(datos));
  await rename(temporal, ARCHIVO_DATOS); // escritura atómica: no queda un archivo a medias
}

/* ---------- Alarmas (lo que en Supabase hace "evaluar-alarmas") ---------- */
function alarmasDe(eq, ahora) {
  return detectarAlarmas(eq, datos.lecturas[eq.id], ahora)
    .filter((e) => e.inicio !== null)
    .map((e) => {
      const id = eq.id + "|" + e.tipo + "|" + e.inicio;
      const r = datos.revisadas[id];
      return {
        id, equipo_id: eq.id, tipo: e.tipo, inicio: e.inicio, fin: e.fin, valorMax: e.valorMax,
        estado: estadoAlarma(e, Boolean(r)),
        revisada_por: r ? r.por : null,
        revisada_en: r ? r.en : null
      };
    });
}

const abiertasAntes = new Set();
function vigilar() {
  const ahora = Date.now();
  const abiertas = new Set();
  for (const eq of config.equipos) {
    for (const a of alarmasDe(eq, ahora)) {
      if (a.fin !== null) continue;
      abiertas.add(a.id);
      if (!abiertasAntes.has(a.id)) {
        const texto = a.tipo === "sin_datos" ? "SIN DATOS (el sensor dejó de reportar)" : "TEMPERATURA ALTA";
        log("🚨 ALARMA " + eq.nombre + ": " + texto);
        emitir("alarma", { id: a.id });
      }
    }
  }
  for (const id of abiertasAntes) {
    if (!abiertas.has(id)) {
      const eq = equipoPorId.get(id.split("|")[0]);
      log("✅ Resuelta: " + (eq ? eq.nombre : id) + " (" + id.split("|")[1] + ")");
      emitir("alarma", { id });
    }
  }
  abiertasAntes.clear();
  abiertas.forEach((id) => abiertasAntes.add(id));
}

/* ---------- Tiempo real (Server-Sent Events) ---------- */
const clientes = new Set();
function emitir(evento, cuerpo) {
  const mensaje = "event: " + evento + "\ndata: " + JSON.stringify(cuerpo) + "\n\n";
  for (const res of clientes) res.write(mensaje);
}

/* ---------- Utilidades HTTP ---------- */
function log(texto) {
  const hora = new Date().toLocaleTimeString("es-CR", { hour12: true });
  console.log("[" + hora + "] " + texto);
}

function json(res, estado, cuerpo) {
  res.writeHead(estado, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(cuerpo));
}

function leerCuerpo(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const partes = [];
    req.on("data", (p) => {
      total += p.length;
      if (total > MAX_CUERPO) {
        reject(new Error("demasiado grande"));
        req.destroy();
      } else partes.push(p);
    });
    req.on("end", () => resolve(Buffer.concat(partes).toString("utf8")));
    req.on("error", reject);
  });
}

const formatoTemp = (t) => t.toFixed(1).replace(".", ",").replace("-", "−") + " °C";

/* ---------- POST /functions/v1/ingesta ---------- */
async function ingesta(req, res) {
  let cuerpo;
  try {
    cuerpo = JSON.parse(await leerCuerpo(req));
  } catch {
    return json(res, 400, { error: "El cuerpo no es JSON válido." });
  }
  if (!cuerpo || typeof cuerpo !== "object") return json(res, 400, { error: "El cuerpo no es JSON válido." });

  const deviceId = typeof cuerpo.device_id === "string" ? cuerpo.device_id : "";
  // El token va en el encabezado (ESP32) o en el cuerpo (simulador visual del navegador)
  const token = req.headers["x-device-token"] ?? (typeof cuerpo.token === "string" ? cuerpo.token : "");
  if (!deviceId || !token) return json(res, 401, { error: "Faltan device_id o X-Device-Token." });

  // Misma respuesta para "no existe" y "token incorrecto"
  const disp = dispositivos.get(deviceId);
  if (!disp || !disp.equipo.activo || !timingSafeEqual(sha256(token), disp.tokenHash)) {
    log("⛔ Rechazado " + deviceId + ": no autorizado");
    return json(res, 401, { error: "No autorizado." });
  }

  const ahora = Date.now();
  const resultado = validarLecturas(cuerpo, ahora);
  if (resultado.error) return json(res, 400, { error: resultado.error });

  // Equipo apagado: se responde bien pero no se guarda nada
  if (pausaActiva(disp.equipo, ahora)) {
    disp.ultimoContacto = ahora;
    log("⏸️  " + deviceId + ": equipo apagado, la lectura no se guarda");
    return json(res, 200, { aceptadas: 0, rechazadas: [], en_pausa: true, mensaje: "Equipo apagado: la lectura no se guarda.", servidor_ts: Math.floor(ahora / 1000) });
  }

  const { filas, rechazadas } = resultado;
  // Modo presentación: alarmas en ~1 min mientras el simulador visual lo pida
  if (cuerpo.presentacion === true) disp.equipo.presentacion_hasta = ahora + PRESENTACION_MS;
  const serie = datos.lecturas[disp.equipo.id];
  const ultimaAntes = serie.length ? serie[serie.length - 1].t : 0;
  const nuevas = agregarSinDuplicar(serie, filas);
  disp.ultimoContacto = ahora;
  if (nuevas) pendienteGuardar = true;

  if (filas.length) {
    const ultima = filas.reduce((m, f) => (f.t > m.t ? f : m), filas[0]);
    log("📥 " + deviceId + " (" + disp.equipo.nombre + "): " +
      (filas.length === 1 ? formatoTemp(ultima.temp) : filas.length + " lecturas en lote, última " + formatoTemp(ultima.temp)) +
      (nuevas < filas.length ? " · " + (filas.length - nuevas) + " repetidas ignoradas" : "") +
      (rechazadas.length ? " · " + rechazadas.length + " rechazadas" : ""));
    // Solo avisa al portal si llegó algo más nuevo que lo que ya tenía
    if (ultima.t > ultimaAntes) emitir("lectura", { equipo_id: disp.equipo.id, t: ultima.t, temp: ultima.temp });
    else if (nuevas) emitir("lectura", { equipo_id: disp.equipo.id, t: null, temp: null });
    vigilar();
  } else {
    log("⚠️  " + deviceId + ": todas las lecturas rechazadas (" + rechazadas.map((r) => r.motivo).join(", ") + ")");
  }

  return json(res, filas.length ? 201 : 422, {
    aceptadas: filas.length,
    rechazadas,
    servidor_ts: Math.floor(ahora / 1000)
  });
}

/* ---------- API para el portal (/api/local/...) ---------- */
async function api(req, res, url) {
  const ruta = url.pathname.slice("/api/local/".length);

  if (req.method === "GET" && ruta === "info") {
    return json(res, 200, { comercio: config.comercio, equipos: equiposPublicos() });
  }

  if (req.method === "POST" && ruta === "login") {
    let c = {};
    try { c = JSON.parse(await leerCuerpo(req)); } catch { /* cuerpo vacío */ }
    const ok = String(c.email || "").trim().toLowerCase() === config.usuario.email.toLowerCase() && c.clave === config.usuario.clave;
    return ok ? json(res, 200, { email: config.usuario.email }) : json(res, 401, { error: "Correo o contraseña incorrectos." });
  }

  if (req.method === "GET" && ruta === "lecturas") {
    const eq = equipoPorId.get(url.searchParams.get("equipo"));
    if (!eq) return json(res, 404, { error: "No encontramos ese equipo." });
    const desde = Number(url.searchParams.get("desde")) || 0;
    const hasta = Number(url.searchParams.get("hasta")) || Date.now();
    return json(res, 200, datos.lecturas[eq.id].filter((l) => l.t >= desde && l.t <= hasta));
  }

  if (req.method === "GET" && ruta === "alarmas") {
    const ahora = Date.now();
    return json(res, 200, config.equipos.flatMap((eq) => alarmasDe(eq, ahora)));
  }

  if (req.method === "POST" && ruta === "reconocer") {
    let c = {};
    try { c = JSON.parse(await leerCuerpo(req)); } catch { /* cuerpo vacío */ }
    const id = String(c.id || "");
    const eq = equipoPorId.get(id.split("|")[0]);
    const alarma = eq && alarmasDe(eq, Date.now()).find((a) => a.id === id);
    if (!alarma || alarma.estado !== "activa") return json(res, 409, { error: "Esa alarma ya no está activa." });
    datos.revisadas[id] = { por: String(c.por || config.usuario.email), en: Date.now() };
    pendienteGuardar = true;
    log("👀 Alarma revisada: " + eq.nombre + " (" + alarma.tipo + ")");
    emitir("alarma", { id });
    return json(res, 200, { ok: true });
  }

  // Apagar / encender el monitoreo (como pausar_equipo / reanudar_equipo en Supabase)
  if (req.method === "POST" && (ruta === "admin/pausar" || ruta === "admin/reanudar")) {
    let c = {};
    try { c = JSON.parse(await leerCuerpo(req)); } catch { /* cuerpo vacío */ }
    if (c.clave !== config.clave_configuracion) return json(res, 200, { ok: false, error: "Contraseña de configuración incorrecta." });
    const eq = equipoPorId.get(c.id);
    if (!eq) return json(res, 404, { error: "No encontramos ese equipo." });
    const abierta = pausaActiva(eq, Date.now());
    if (ruta === "admin/pausar") {
      const motivo = String(c.motivo || "").trim();
      if (motivo.length < 3 || motivo.length > 200) return json(res, 400, { error: "Escriba el motivo (entre 3 y 200 caracteres)." });
      if (abierta) return json(res, 409, { error: "Ese equipo ya está apagado." });
      eq.pausas.push({ inicio: Date.now(), fin: null, motivo });
      log("⏸️  " + eq.nombre + ": monitoreo APAGADO (" + motivo + ")");
    } else {
      if (!abierta) return json(res, 409, { error: "Ese equipo ya está encendido." });
      abierta.fin = Date.now();
      log("▶️  " + eq.nombre + ": monitoreo encendido");
    }
    pendienteGuardar = true;
    emitir("alarma", { id: eq.id });
    return json(res, 200, { ok: true });
  }

  // Configuración de equipos (misma validación que guardar_equipo en Supabase)
  if (req.method === "POST" && (ruta === "admin/verificar" || ruta === "admin/equipo")) {
    let c = {};
    try { c = JSON.parse(await leerCuerpo(req)); } catch { /* cuerpo vacío */ }
    if (c.clave !== config.clave_configuracion) return json(res, 200, { ok: false, error: "Contraseña de configuración incorrecta." });
    if (ruta === "admin/verificar") return json(res, 200, { ok: true });
    const eq = equipoPorId.get(c.id);
    if (!eq) return json(res, 404, { error: "No encontramos ese equipo." });
    const nombre = String(c.nombre || "").trim();
    const meta = Number(c.meta), umbral = Number(c.umbral_alarma);
    const per = Number(c.min_persistencia), sin = Number(c.min_sin_datos);
    const problema =
      nombre.length < 2 || nombre.length > 40 ? "El nombre debe tener entre 2 y 40 caracteres." :
      !Number.isFinite(meta) || !Number.isFinite(umbral) || meta < -40 || umbral > 20 ? "Revise las temperaturas: deben estar entre −40 °C y 20 °C." :
      meta >= umbral ? "La temperatura ideal debe ser más fría que la de alarma." :
      !(per >= 5 && per <= 240) ? "Los minutos antes de alarmar deben estar entre 5 y 240." :
      !(sin >= 10 && sin <= 240) ? "Los minutos sin datos deben estar entre 10 y 240." : "";
    if (problema) return json(res, 400, { error: problema });
    Object.assign(eq, { nombre, meta: Math.round(meta * 10) / 10, umbral_alarma: Math.round(umbral * 10) / 10, min_persistencia: Math.round(per), min_sin_datos: Math.round(sin) });
    log("⚙️  Configuración: " + eq.nombre + " · ideal " + formatoTemp(eq.meta) + " · alarma " + formatoTemp(eq.umbral_alarma));
    emitir("lectura", { equipo_id: eq.id, t: null, temp: null });
    return json(res, 200, { ok: true });
  }

  if (req.method === "GET" && ruta === "nodos") {
    return json(res, 200, [...dispositivos.values()].map((d) => ({
      device_id: d.equipo.device_id, equipo: d.equipo.nombre, ultimo_contacto: d.ultimoContacto
    })));
  }

  if (req.method === "GET" && ruta === "eventos") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
    res.write("retry: 3000\n\n");
    clientes.add(res);
    req.on("close", () => clientes.delete(res));
    return;
  }

  return json(res, 404, { error: "Ruta desconocida." });
}

/* ---------- Archivos del sitio ---------- */
const TIPOS = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".ico": "image/x-icon", ".webp": "image/webp", ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json"
};
// Carpetas que nunca se sirven (tokens, datos, repositorio, respaldos)
const PROHIBIDAS = ["servidor", "herramientas", "supabase", "docs", "_respaldo", "node_modules", "firmware"];

// Configuración del portal cuando se sirve desde aquí: modo "local"
const CONFIG_LOCAL = `export const CONFIG = { mode: "local" };\n`;

async function archivo(req, res, url) {
  let ruta;
  try { ruta = decodeURIComponent(url.pathname); } catch { return json(res, 400, { error: "Ruta inválida." }); }
  if (ruta.endsWith("/")) ruta += "index.html"; // "/" y "/simulador/"
  if (ruta === "/js/config.js") {
    res.writeHead(200, { "Content-Type": TIPOS[".js"], "Cache-Control": "no-store" });
    return res.end(CONFIG_LOCAL);
  }

  const completa = path.resolve(RAIZ, "." + ruta);
  const relativa = path.relative(RAIZ, completa);
  const primera = relativa.split(path.sep)[0];
  const tipo = TIPOS[path.extname(completa).toLowerCase()];
  if (relativa.startsWith("..") || path.isAbsolute(relativa) || primera.startsWith(".") || PROHIBIDAS.includes(primera) || !tipo) {
    return json(res, 404, { error: "No encontrado." });
  }
  try {
    const contenido = await readFile(completa);
    res.writeHead(200, { "Content-Type": tipo, "Cache-Control": "no-cache" });
    res.end(contenido);
  } catch {
    json(res, 404, { error: "No encontrado." });
  }
}

/* ---------- Arranque ---------- */
await cargar();

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    // Misma dirección que en Supabase (/rest/v1/rpc/ingesta); se aceptan también las anteriores
    if (["/rest/v1/rpc/ingesta", "/functions/v1/ingesta", "/ingesta"].includes(url.pathname)) {
      // El simulador visual puede abrirse desde otra dirección (Live Server): permitir CORS
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", "content-type, apikey, authorization, x-device-token");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
      if (req.method !== "POST") return json(res, 405, { error: "Usa POST." });
      return await ingesta(req, res);
    }
    if (url.pathname.startsWith("/api/local/")) return await api(req, res, url);
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "Método no permitido." });
    return await archivo(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: "Error interno." });
  }
});

servidor.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.error("El puerto " + PUERTO + " ya está en uso. Cierre el otro servidor o use otro puerto: $env:PORT=8081; npm run servidor");
  } else console.error(e);
  process.exit(1);
});

servidor.listen(PUERTO, "0.0.0.0", () => {
  const ips = Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address);
  console.log("\n  Refrigeración RZ — servidor local de laboratorio\n");
  console.log("  Portal:          http://localhost:" + PUERTO + "/login.html");
  console.log("  Usuario:         " + config.usuario.email + "  ·  clave: " + config.usuario.clave);
  console.log("  Ingesta (PC):    http://localhost:" + PUERTO + "/rest/v1/rpc/ingesta");
  for (const ip of ips) console.log("  Celular / ESP32: http://" + ip + ":" + PUERTO + "  (mismo Wi-Fi)");
  console.log("  Datos:           " + path.relative(RAIZ, ARCHIVO_DATOS) + (existsSync(ARCHIVO_DATOS) ? "" : " (se crea con la primera lectura)"));
  console.log("\n  Ctrl+C para detener.\n");
});

setInterval(vigilar, 60 * 1000);                  // el silencio también avisa
setInterval(() => guardar().catch(console.error), 5000);
setInterval(purgar, 60 * 60 * 1000);
vigilar();

async function salir() {
  pendienteGuardar = true;
  await guardar().catch(console.error);
  process.exit(0);
}
process.on("SIGINT", salir);
process.on("SIGTERM", salir);
