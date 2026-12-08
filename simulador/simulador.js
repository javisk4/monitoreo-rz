/* =========================================================
   Refrigeración RZ — Simulador visual de sensores
   Se abre en la PC (Live Server o http://localhost:8080/simulador/).

   Hace de "local del cliente": 2 congeladores con su sonda DS18B20,
   un nodo ESP32 por congelador y el router del local. Las lecturas
   salen DE VERDAD por internet hacia la ingesta (Supabase o el
   servidor local), con el mismo contrato que usará el ESP32 real
   (docs/esp32-api.md). Lo que el cliente ve en su teléfono sale de aquí.

   Lógica del nodo (igual que el firmware previsto):
   - Mide cada 5 min (o cada 10 s en modo presentación).
   - Descarta −127 °C (sensor desconectado): no envía nada.
   - Sin internet: guarda en memoria (hasta 288) y envía en lote al volver.
   - Sin luz: no mide ni envía. Esas lecturas no existen.
   ========================================================= */

const MIN = 60 * 1000;
const AMBIENTE = 24;          // °C del local: hasta ahí sube un congelador sin frío
const MAX_BUFER = 288;
const VELOCIDAD = { real: 1, presentacion: 10 };        // la física va 10× más rápido en presentación
const INTERVALO_S = { real: 300, presentacion: 10 };    // segundos entre lecturas
const LATIDO_S = 60;                                     // "el simulador está abierto" (solo Supabase)

// umbral/meta solo colorean la pantallita del simulador; las alarmas reales usan
// la configuración guardada en Supabase (página Configuración del portal).
const EQUIPOS = [
  { n: 1, deviceId: "rz-0001", nombre: "Congelador 1", base: -19.2, amplitud: 1.2, periodoMin: 60, umbral: -12, meta: -18 },
  { n: 2, deviceId: "rz-0002", nombre: "Congelador 2", base: -19.6, amplitud: 1.0, periodoMin: 50, umbral: -12, meta: -18 }
];

/* ---------- Estado ---------- */
const estado = {
  modo: leer("rz-sim-modo", "presentacion"),
  sinInternet: false,
  sinLuz: false,
  relojSim: Date.now() / 1000,     // segundos simulados (para el ciclo del compresor)
  proxima: 0
};
for (const eq of EQUIPOS) {
  Object.assign(eq, {
    temp: eq.base, puerta: false, falla: false, sensorSuelto: false,
    manual: false, valorManual: -18, bufer: [], enviando: false,
    ultimaEnviada: null, ultimaEnviadaEn: null, ui: {}
  });
}

/* ---------- Configuración de la conexión (solo en este navegador) ---------- */
const desdeServidorLocal = location.port === "8080" || location.pathname.startsWith("/simulador");
const CONFIG_INICIAL = {
  destino: "local",
  urlLocal: desdeServidorLocal ? location.origin : "http://localhost:8080",
  urlSupabase: "", clave: "", token1: "", token2: "", portal: ""
};
// Si el portal ya está conectado a Supabase (js/config.js), se usan esa dirección y esa clave
try {
  const { CONFIG } = await import("../js/config.js");
  if (CONFIG.mode === "supabase" && CONFIG.supabaseUrl && !CONFIG.supabaseUrl.includes("TU-PROYECTO")) {
    Object.assign(CONFIG_INICIAL, { destino: "supabase", urlSupabase: CONFIG.supabaseUrl, clave: CONFIG.supabaseAnonKey });
  }
} catch { /* sin js/config.js: se queda en el laboratorio local */ }
let config = { ...CONFIG_INICIAL, ...leer("rz-sim-config", {}) };
// Completa la dirección y la clave si quedaron vacías en una configuración guardada antes
if (!config.urlSupabase) config.urlSupabase = CONFIG_INICIAL.urlSupabase;
if (!config.clave) config.clave = CONFIG_INICIAL.clave;

function leer(clave, porDefecto) {
  try { const v = localStorage.getItem(clave); return v === null ? porDefecto : JSON.parse(v); } catch { return porDefecto; }
}
function guardar(clave, valor) {
  try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* modo privado */ }
}

function destino() {
  if (config.destino === "supabase") {
    const base = (config.urlSupabase || "").replace(/\/$/, "");
    return {
      nombre: "Supabase (internet)", base, listo: Boolean(base && config.clave && config.token1 && config.token2),
      headers: { "Content-Type": "application/json", apikey: config.clave,
        ...(config.clave.startsWith("eyJ") ? { Authorization: "Bearer " + config.clave } : {}) },
      token: (eq) => (eq.n === 1 ? config.token1 : config.token2),
      // El portal publicado: si se abre en 127.0.0.1, los avisos quedarían a nombre de esta PC
      portal: config.portal || "https://refrigeracionrz.com/login.html"
    };
  }
  const base = (config.urlLocal || CONFIG_INICIAL.urlLocal).replace(/\/$/, "");
  return {
    nombre: "Laboratorio en esta PC", base, listo: true,
    headers: { "Content-Type": "application/json" },
    token: (eq) => "token-local-000" + eq.n,
    portal: base + "/login.html"
  };
}

/* ---------- Formatos ---------- */
const fmtTemp = (t) => (t < 0 ? "−" : "") + Math.abs(t).toFixed(1).replace(".", ",") + " °C";
const fmtHora = (d = new Date()) => d.toLocaleTimeString("es-CR", { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ---------- Registro "Qué está pasando" ---------- */
const registro = document.getElementById("registro");
function anotar(texto, tipo = "nota", detalle = "") {
  const li = document.createElement("li");
  li.className = "is-" + tipo;
  li.innerHTML = "<time>" + fmtHora() + "</time>" + esc(texto) + (detalle ? "<br><code>" + esc(detalle) + "</code>" : "");
  registro.prepend(li);
  while (registro.children.length > 80) registro.lastChild.remove();
}
document.getElementById("limpiar").addEventListener("click", () => { registro.innerHTML = ""; });

/* ---------- Física de cada congelador ---------- */
function pasoFisico(dtSeg) {
  const v = VELOCIDAD[estado.modo];
  const dtMin = (dtSeg * v) / 60;
  estado.relojSim += dtSeg * v;
  for (const eq of EQUIPOS) {
    if (eq.manual) {
      eq.temp += (eq.valorManual - eq.temp) * Math.min(1, 0.6 * dtSeg);
    } else if (eq.falla || estado.sinLuz) {
      // Sin compresor: sube despacio hacia la temperatura del local (más rápido con la puerta abierta)
      eq.temp = Math.min(AMBIENTE, eq.temp + (eq.puerta ? 1.0 : 0.5) * dtMin);
    } else if (eq.puerta) {
      eq.temp = Math.min(AMBIENTE, eq.temp + 0.8 * dtMin);
    } else {
      // Funcionando: ciclo del compresor alrededor de la temperatura base
      const objetivo = eq.base + eq.amplitud * Math.sin((2 * Math.PI * estado.relojSim) / (eq.periodoMin * 60));
      eq.temp = eq.temp > objetivo + 0.05 ? Math.max(objetivo, eq.temp - 0.6 * dtMin) : objetivo;
    }
  }
}

/* ---------- Animación de los paquetes ---------- */
const svgPaquetes = document.getElementById("paquetes");
function viajar(idRuta, clase, ms = 900) {
  const ruta = document.getElementById(idRuta);
  const largo = ruta.getTotalLength();
  const punto = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  punto.setAttribute("r", "9");
  punto.setAttribute("class", "paquete " + clase);
  svgPaquetes.appendChild(punto);
  const reducir = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Con la ventana minimizada el navegador pausa las animaciones: no esperar por ellas
  if (document.hidden) { punto.remove(); return Promise.resolve(); }
  const animacion = new Promise((resolve) => {
    const inicio = performance.now();
    function cuadro(ahora) {
      const p = reducir ? 1 : Math.min(1, (ahora - inicio) / ms);
      const { x, y } = ruta.getPointAtLength(p * largo);
      punto.setAttribute("cx", x);
      punto.setAttribute("cy", y);
      if (p < 1) requestAnimationFrame(cuadro);
      else { setTimeout(() => punto.remove(), 250); resolve(); }
    }
    requestAnimationFrame(cuadro);
  });
  // Tope: si la ventana se minimiza a mitad de camino, seguir de todos modos
  const tope = new Promise((resolve) => setTimeout(() => { punto.remove(); resolve(); }, ms + 400));
  return Promise.race([animacion, tope]);
}

function led(eq, clase) {
  const el = document.querySelector("#nodo-" + eq.n + " .nodo__led");
  el.setAttribute("class", "nodo__led" + (clase ? " is-" + clase : ""));
}

/* ---------- El nodo ESP32: medir y enviar ---------- */
function medir(eq, motivo = "") {
  if (estado.sinLuz) return;
  if (eq.sensorSuelto) {
    led(eq, "error");
    anotar(eq.nombre + ": la ESP32 lee −127 °C (sensor desconectado) y descarta el valor. No envía nada; el servidor notará el silencio.", "error");
    return;
  }
  // 3 muestras y promedio, como el firmware
  const muestras = [0, 1, 2].map(() => eq.temp + (Math.random() - 0.5) * 0.3);
  const valor = Math.round((muestras.reduce((s, m) => s + m, 0) / 3) * 100) / 100;
  eq.bufer.push({ ts: Math.floor(Date.now() / 1000), temperatura_c: valor });
  if (eq.bufer.length > MAX_BUFER) eq.bufer.shift();

  if (estado.sinInternet) {
    led(eq, "bufer");
    viajar("ruta-" + eq.n, "paquete--bufer", 700);
    anotar(eq.nombre + ": mide " + fmtTemp(valor) + ". El router no tiene internet: la ESP32 la guarda en memoria (" + eq.bufer.length + " pendiente" + (eq.bufer.length === 1 ? "" : "s") + ").", "evento");
    pintar();
    return;
  }
  enviar(eq, motivo);
}

async function enviar(eq, motivo = "") {
  if (eq.enviando || !eq.bufer.length || estado.sinInternet || estado.sinLuz) return;
  const d = destino();
  if (!d.listo) {
    anotar("Falta configurar la conexión con Supabase. Toque «⚙ Conexión».", "error");
    return;
  }
  eq.enviando = true;
  const lote = eq.bufer.slice(0, MAX_BUFER);
  const extra = { device_id: eq.deviceId, token: d.token(eq), presentacion: estado.modo === "presentacion" };
  const cuerpo = lote.length === 1 ? { ...extra, ...lote[0] } : { ...extra, lecturas: lote };
  const url = d.base + "/rest/v1/rpc/ingesta";
  const resumen = lote.length === 1 ? fmtTemp(lote[0].temperatura_c) : lote.length + " lecturas en un lote";

  try {
    await viajar("ruta-" + eq.n, "paquete--ok", 700);
    await viajar("ruta-internet", "paquete--ok", 700);
    const res = await fetch(url, { method: "POST", headers: d.headers, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(12000) });
    const r = await res.json().catch(() => ({}));
    const visible = { ...cuerpo, token: "••••" };

    if (res.ok && r.en_pausa) {
      eq.bufer.splice(0, lote.length);
      led(eq, "bufer");
      nube("⏸ " + eq.deviceId + " · equipo apagado");
      anotar(eq.nombre + ": el servidor respondió " + res.status + " pero NO guardó la lectura: el monitoreo de este equipo está apagado (mantenimiento).", "evento");
    } else if (res.ok) {
      eq.bufer.splice(0, lote.length);
      eq.ultimaEnviada = lote[lote.length - 1].temperatura_c;
      eq.ultimaEnviadaEn = Date.now();
      led(eq, "ok");
      nube("✓ " + res.status + " · " + eq.deviceId + " · " + resumen);
      viajar("ruta-app", "paquete--ok", 600);
      anotar(eq.nombre + (motivo ? " (" + motivo + ")" : "") + ": envió " + resumen + " → el servidor respondió " + res.status + " (guardada).",
        "ok", "POST " + url.replace(/^https?:\/\//, "") + "  " + JSON.stringify(visible));
    } else if (res.status === 400 || res.status === 422) {
      eq.bufer.splice(0, lote.length);
      led(eq, "error");
      nube("✗ " + res.status + " · rechazada", true);
      anotar(eq.nombre + ": el servidor rechazó la lectura (" + res.status + "): " + (r.error || r.message || "datos inválidos"), "error");
    } else if (res.status === 401) {
      led(eq, "error");
      nube("✗ 401 · token rechazado", true);
      anotar(eq.nombre + ": token rechazado (401). Revise los tokens en «⚙ Conexión». La lectura queda en memoria.", "error");
    } else {
      throw new Error("HTTP " + res.status);
    }
  } catch (e) {
    led(eq, "error");
    nube("✗ sin respuesta", true);
    anotar(eq.nombre + ": no se pudo conectar con " + d.nombre + " (" + (e.message || e) + "). La lectura queda en memoria y se reintenta en el próximo ciclo." +
      (config.destino === "local" ? " ¿Está corriendo «npm.cmd run servidor»?" : ""), "error");
  } finally {
    eq.enviando = false;
    pintar();
  }
}

function nube(texto, error = false) {
  const el = document.getElementById("nube-estado");
  el.textContent = texto.length > 42 ? texto.slice(0, 41) + "…" : texto;
  el.setAttribute("class", "nube__estado" + (error ? " is-error" : ""));
}

/* "El simulador está abierto": con esto la nube no activa su respaldo automático */
async function latido() {
  const d = destino();
  if (config.destino !== "supabase" || !d.listo) return;
  try {
    await fetch(d.base + "/rest/v1/rpc/simulador_latido", {
      method: "POST", headers: d.headers, body: JSON.stringify({ token: d.token(EQUIPOS[0]) }), signal: AbortSignal.timeout(10000)
    });
  } catch { /* se reintenta en el próximo minuto */ }
}

/* ---------- Ciclo de lecturas ---------- */
function reiniciarCiclo() { estado.proxima = Date.now() + INTERVALO_S[estado.modo] * 1000; }
function cicloLecturas() {
  for (const eq of EQUIPOS) medir(eq);
  reiniciarCiclo();
}

/* ---------- Pantalla ---------- */
function etiquetaEstado(eq) {
  if (estado.sinLuz) return ["Sin energía", "alerta"];
  if (eq.sensorSuelto) return ["Sensor desconectado", "alerta"];
  if (eq.falla) return ["Falla del equipo", "alerta"];
  if (eq.manual) return ["Control manual", "aviso"];
  if (eq.puerta) return ["Puerta abierta", "aviso"];
  return ["Funcionando", ""];
}

function pintar() {
  const svg = document.getElementById("svg");
  svg.classList.toggle("sin-internet", estado.sinInternet);
  svg.classList.toggle("sin-luz", estado.sinLuz);
  const router = document.querySelector(".router__estado");
  router.textContent = estado.sinLuz ? "Sin energía" : estado.sinInternet ? "Sin internet" : "Internet OK";

  for (const eq of EQUIPOS) {
    const g = document.getElementById("cong-" + eq.n);
    g.classList.toggle("puerta-abierta", eq.puerta);
    g.classList.toggle("en-falla", eq.falla);
    g.classList.toggle("sensor-suelto", eq.sensorSuelto);
    g.classList.toggle("is-alta", eq.temp > eq.umbral);
    g.classList.toggle("is-sobre-meta", eq.temp > eq.meta && eq.temp <= eq.umbral);
    g.querySelector(".congelador__temp").textContent = fmtTemp(eq.temp);
    document.querySelector("#nodo-" + eq.n + " .nodo__bufer").textContent =
      eq.bufer.length && (estado.sinInternet || eq.enviando) ? eq.bufer.length + " en memoria" : "";
    if (estado.sinLuz) led(eq, "");

    const u = eq.ui;
    u.temp.textContent = fmtTemp(eq.temp);
    u.enviada.textContent = eq.ultimaEnviada === null ? "—" : fmtTemp(eq.ultimaEnviada);
    u.hace.textContent = eq.ultimaEnviadaEn ? "hace " + Math.round((Date.now() - eq.ultimaEnviadaEn) / 1000) + " s" : "todavía no se envía";
    const [texto, tipo] = etiquetaEstado(eq);
    u.estado.textContent = eq.temp > eq.umbral && !estado.sinLuz ? texto + " · pasó el límite" : texto;
    u.estado.className = "etiqueta" + (tipo || eq.temp > eq.umbral ? " is-" + (eq.temp > eq.umbral ? "alerta" : tipo) : "");
    u.puerta.setAttribute("aria-pressed", String(eq.puerta));
    u.puerta.textContent = eq.puerta ? "🚪 Cerrar puerta" : "🚪 Abrir puerta";
    u.falla.setAttribute("aria-pressed", String(eq.falla));
    u.falla.textContent = eq.falla ? "🔧 Reparar equipo" : "⚠ Falla del equipo";
    u.sensor.setAttribute("aria-pressed", String(eq.sensorSuelto));
    u.sensor.textContent = eq.sensorSuelto ? "🔌 Conectar sensor" : "🔌 Desconectar sensor";
    u.enviar.disabled = estado.sinLuz;
  }

  const restante = Math.max(0, Math.round((estado.proxima - Date.now()) / 1000));
  const mm = Math.floor(restante / 60), ss = String(restante % 60).padStart(2, "0");
  document.getElementById("proxima").textContent = estado.sinLuz
    ? "Sin luz: los nodos están apagados y no miden."
    : "Próxima lectura automática en " + (mm ? mm + ":" + ss + " min" : restante + " s") +
      (estado.modo === "presentacion" ? " · la física va 10× más rápido y la alarma salta tras 1 min fuera de rango." : ".");

  const botonInternet = document.querySelector('[data-accion-local="internet"]');
  botonInternet.setAttribute("aria-pressed", String(estado.sinInternet));
  botonInternet.textContent = estado.sinInternet ? "🌐 Restablecer internet" : "🌐 Cortar internet";
  const botonLuz = document.querySelector('[data-accion-local="luz"]');
  botonLuz.setAttribute("aria-pressed", String(estado.sinLuz));
  botonLuz.textContent = estado.sinLuz ? "💡 Volver la luz" : "💡 Corte de luz";
}

function pintarDestino() {
  const d = destino();
  const el = document.getElementById("estado-destino");
  el.className = "estado-destino" + (d.listo ? " is-ok" : "");
  el.textContent = d.listo
    ? "Enviando a: " + d.nombre + " · " + d.base + "/rest/v1/rpc/ingesta"
    : "Falta pegar los tokens de los sensores: toque «⚙ Conexión» (están en Supabase → Table Editor → simulador).";
  document.getElementById("ver-portal").href = d.portal;
}

/* ---------- Controles de cada congelador ---------- */
const plantilla = document.getElementById("plantilla-equipo");
for (const eq of EQUIPOS) {
  const nodo = plantilla.content.cloneNode(true);
  const tarjeta = nodo.querySelector(".equipo");
  tarjeta.querySelector("[data-nombre]").textContent = eq.nombre + " · " + eq.deviceId;
  eq.ui = {
    temp: tarjeta.querySelector("[data-temp]"),
    enviada: tarjeta.querySelector("[data-enviada]"),
    hace: tarjeta.querySelector("[data-hace]"),
    estado: tarjeta.querySelector("[data-estado]"),
    puerta: tarjeta.querySelector('[data-accion="puerta"]'),
    falla: tarjeta.querySelector('[data-accion="falla"]'),
    sensor: tarjeta.querySelector('[data-accion="sensor"]'),
    enviar: tarjeta.querySelector('[data-accion="enviar"]')
  };
  const rapidez = () => (estado.modo === "presentacion" ? "~1 min" : "15 min");

  eq.ui.puerta.addEventListener("click", () => {
    eq.puerta = !eq.puerta;
    anotar(eq.puerta
      ? eq.nombre + ": se abrió la puerta. La temperatura sube. Si se cierra pronto (antes de " + rapidez() + " sobre el límite de alarma), no hay alarma: es un pico normal."
      : eq.nombre + ": se cerró la puerta. El compresor recupera la temperatura.", "evento");
    pintar();
  });
  eq.ui.falla.addEventListener("click", () => {
    eq.falla = !eq.falla;
    anotar(eq.falla
      ? eq.nombre + ": FALLA del equipo (el compresor dejó de enfriar). La temperatura sube sin parar; tras " + rapidez() + " sobre el límite de alarma el servidor abre la alarma y avisa al teléfono."
      : eq.nombre + ": equipo reparado. Cuando una lectura vuelva a estar bajo el límite de alarma, la alarma se resuelve sola.", "evento");
    pintar();
  });
  eq.ui.sensor.addEventListener("click", () => {
    eq.sensorSuelto = !eq.sensorSuelto;
    anotar(eq.sensorSuelto
      ? eq.nombre + ": se desconectó la sonda. La ESP32 recibirá −127 °C y no enviará nada. El servidor da la alarma «Sin datos» tras " + rapidez() + " de silencio: el silencio también avisa."
      : eq.nombre + ": sonda conectada otra vez. Las lecturas vuelven a llegar.", "evento");
    pintar();
  });
  eq.ui.enviar.addEventListener("click", () => medir(eq, "envío manual"));

  const casilla = tarjeta.querySelector("[data-manual]");
  const deslizador = tarjeta.querySelector("[data-valor]");
  const salida = tarjeta.querySelector("[data-valor-texto]");
  casilla.addEventListener("change", () => {
    eq.manual = casilla.checked;
    deslizador.disabled = !eq.manual;
    if (eq.manual) {
      eq.valorManual = Math.round(eq.temp * 2) / 2;
      deslizador.value = eq.valorManual;
      salida.textContent = fmtTemp(eq.valorManual);
    }
    anotar(eq.manual
      ? eq.nombre + ": control manual activado. Mueva el deslizador para fijar la temperatura que «mide» la sonda."
      : eq.nombre + ": control manual desactivado. El congelador vuelve a su comportamiento normal.", "evento");
    pintar();
  });
  deslizador.addEventListener("input", () => {
    eq.valorManual = Number(deslizador.value);
    salida.textContent = fmtTemp(eq.valorManual);
  });
  document.getElementById("equipos").appendChild(nodo);
}

/* ---------- Controles del local ---------- */
document.querySelectorAll("[data-accion-local]").forEach((b) => b.addEventListener("click", () => {
  const accion = b.dataset.accionLocal;
  if (accion === "internet") {
    estado.sinInternet = !estado.sinInternet;
    if (estado.sinInternet) {
      anotar("Se cayó el internet del local. Los sensores siguen midiendo y cada ESP32 guarda sus lecturas en memoria. En el portal aparecerá «Sin datos» tras " + (estado.modo === "presentacion" ? "~1 min" : "15 min") + ".", "evento");
    } else {
      anotar("Volvió el internet: cada ESP32 envía sus lecturas guardadas en un solo lote, con su hora original. La gráfica queda completa.", "evento");
      EQUIPOS.forEach((eq) => enviar(eq, "lote tras el corte"));
    }
  } else if (accion === "luz") {
    estado.sinLuz = !estado.sinLuz;
    anotar(estado.sinLuz
      ? "CORTE DE LUZ en el local: los compresores, los nodos y el router se apagan. Nadie mide ni envía; los congeladores se calientan. El servidor dará la alarma «Sin datos»."
      : "Volvió la luz: los nodos se reinician y vuelven a medir. Lo ocurrido durante el apagón no se midió: en la gráfica queda un hueco.", "evento");
    if (!estado.sinLuz) { reiniciarCiclo(); setTimeout(cicloLecturas, 1500); }
  } else {
    estado.sinInternet = false;
    estado.sinLuz = false;
    for (const eq of EQUIPOS) {
      Object.assign(eq, { puerta: false, falla: false, sensorSuelto: false, manual: false, temp: eq.base });
      const tarjeta = eq.ui.temp.closest(".equipo");
      tarjeta.querySelector("[data-manual]").checked = false;
      tarjeta.querySelector("[data-valor]").disabled = true;
    }
    anotar("Todo vuelve a la normalidad: puertas cerradas, equipos funcionando, sensores conectados, con luz e internet.", "evento");
    EQUIPOS.forEach((eq) => enviar(eq, "lote pendiente"));
  }
  pintar();
}));

/* ---------- Modo real / presentación ---------- */
function pintarModo() {
  document.querySelectorAll("[data-modo]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.modo === estado.modo)));
}
document.querySelectorAll("[data-modo]").forEach((b) => b.addEventListener("click", () => {
  if (estado.modo === b.dataset.modo) return;
  estado.modo = b.dataset.modo;
  guardar("rz-sim-modo", estado.modo);
  pintarModo();
  reiniciarCiclo();
  anotar(estado.modo === "presentacion"
    ? "Modo PRESENTACIÓN: una lectura cada 10 s, la física va 10× más rápido y el servidor usa reglas cortas (alarma tras 1 min fuera de rango). Se apaga solo 5 min después de la última lectura."
    : "Modo REAL: una lectura cada 5 min, como el ESP32 instalado. Alarma según la configuración de cada equipo (por defecto: 15 min sobre el límite o 15 min sin datos).", "nota");
  pintar();
}));

/* ---------- Diálogo de conexión ---------- */
const dialogo = document.getElementById("dialogo-conexion");
const form = document.getElementById("form-conexion");
function mostrarCampos() {
  const elegido = form.elements.destino.value;
  form.querySelectorAll("[data-campos]").forEach((c) => { c.hidden = c.dataset.campos !== elegido; });
}
document.getElementById("abrir-conexion").addEventListener("click", () => {
  form.elements.destino.value = config.destino;
  for (const k of ["urlLocal", "urlSupabase", "clave", "token1", "token2", "portal"]) form.elements[k].value = config[k] || "";
  mostrarCampos();
  dialogo.showModal();
});
form.addEventListener("change", mostrarCampos);
document.getElementById("cancelar-conexion").addEventListener("click", () => dialogo.close());
form.addEventListener("submit", () => {
  const f = form.elements;
  config = {
    destino: f.destino.value,
    urlLocal: f.urlLocal.value.trim() || CONFIG_INICIAL.urlLocal,
    urlSupabase: f.urlSupabase.value.trim(), clave: f.clave.value.trim(),
    token1: f.token1.value.trim(), token2: f.token2.value.trim(), portal: f.portal.value.trim()
  };
  guardar("rz-sim-config", config);
  pintarDestino();
  anotar("Conexión guardada: " + destino().nombre + ".", "nota");
  latido();
});

/* ---------- Arranque ---------- */
pintarModo();
pintarDestino();
anotar("Simulador listo. Cada congelador tiene una sonda DS18B20 conectada a una ESP32, que envía por el Wi-Fi del router hacia internet. Use los botones para provocar eventos y vea el resultado en el teléfono.", "nota");
/* El reloj corre en un Worker: con la pestaña minimizada, Chrome frena los
   temporizadores normales (hasta 1 por minuto), pero no los de un Worker.
   Así el simulador sigue midiendo y enviando aunque no se esté mirando. */
let anterior = performance.now();
let ultimoLatido = 0;
function tic() {
  const ahora = performance.now();
  pasoFisico(Math.min(15, (ahora - anterior) / 1000));
  anterior = ahora;
  if (Date.now() >= estado.proxima && !estado.sinLuz) cicloLecturas();
  if (Date.now() - ultimoLatido >= LATIDO_S * 1000) { ultimoLatido = Date.now(); latido(); }
  if (!document.hidden) pintar();
}
try {
  const codigo = "setInterval(() => postMessage(0), 1000);";
  const reloj = new Worker(URL.createObjectURL(new Blob([codigo], { type: "text/javascript" })));
  reloj.onmessage = tic;
} catch {
  setInterval(tic, 1000); // respaldo si el navegador no permite workers
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) pintar(); });
reiniciarCiclo();
setTimeout(cicloLecturas, 1500);

/* ---------- Limpieza: avisos activados por error en esta PC ----------
   Si alguna vez se activaron los avisos en el portal abierto desde
   127.0.0.1:5500, Chrome los muestra como si vinieran de esta PC. Aquí se
   cancela esa suscripción; al siguiente aviso, Supabase ve que ya no
   existe y la borra sola (enviar-avisos borra las respuestas 404/410). */
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.getRegistrations().then(async (registros) => {
    for (const reg of registros) {
      const sub = await reg.pushManager?.getSubscription();
      if (sub) await sub.unsubscribe();
    }
  }).catch(() => {});
}
