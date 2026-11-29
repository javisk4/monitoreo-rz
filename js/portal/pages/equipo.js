/* Refrigeración RZ — equipo.html?id=... (detalle de un equipo) */

import {
  iniciarPortal, revisarAlarmas, crearRepintado, esc, icono, textoMeta, textoAlarma, ultimoDatoHTML,
  estadoHTML, estadoAlarmaHTML, limitesHTML, descripcionEquipo
} from "../ui.js";
import { estadoEquipo, excursiones, reglasVigentes } from "../rules.js";
import { estadisticas } from "../stats.js";
import { formatTemp, formatNumero, formatFechaHora, formatDuracion, formatHace } from "../format.js";
import { graficoTemperatura } from "../charts.js";
import { montarExportarPDF } from "../reporte.js";

const MIN = 60 * 1000;
const DIA = 24 * 60 * MIN;
const HORA = 60 * MIN;
const RANGOS = { "1h": HORA, "4h": 4 * HORA, "12h": 12 * HORA, "24h": DIA, "7d": 7 * DIA, "30d": 30 * DIA };
// Texto del período, con su artículo: "Sin eventos en «la última hora»"
const NOMBRE_RANGO = {
  "1h": "la última hora", "4h": "las últimas 4 horas", "12h": "las últimas 12 horas",
  "24h": "las últimas 24 horas", "7d": "los últimos 7 días", "30d": "los últimos 30 días"
};

const ctx = await iniciarPortal();
const { datos } = ctx;
const equipo = ctx.equiposPorId.get(new URLSearchParams(location.search).get("id"));

const contenido = document.querySelector("[data-contenido]");
if (!equipo) {
  contenido.innerHTML =
    '<div class="card vacio">' + icono("alert", "icon--lg") +
    "<h1>No encontramos ese equipo</h1><p>Puede que el enlace esté incompleto.</p>" +
    '<a class="btn btn--primary" href="portal.html">Volver al panel</a></div>';
  document.getElementById("main").setAttribute("aria-busy", "false");
  await new Promise(() => {}); // detiene el resto de la página sin lanzar errores
}

document.title = equipo.nombre + " | Portal Refrigeración RZ";
document.querySelector("[data-nombre]").textContent = equipo.nombre;
document.querySelector("[data-descripcion]").textContent = descripcionEquipo(equipo);
document.querySelector("[data-limites]").innerHTML = limitesHTML(equipo);
function pintarParametros(ahora) {
  const r = reglasVigentes(equipo, ahora);
  const nota = r.en_presentacion ? " <small>(modo presentación)</small>" : "";
  document.querySelector("[data-parametros]").innerHTML =
    "<div><dt>Alarma si sube de</dt><dd>" + formatTemp(equipo.umbral_alarma) + "</dd></div>" +
    "<div><dt>Temperatura ideal</dt><dd>" + formatTemp(equipo.meta) + " o más frío</dd></div>" +
    "<div><dt>Tiempo antes de alarmar</dt><dd>" + r.min_persistencia + " min" + nota + "</dd></div>" +
    "<div><dt>Alarma «Sin datos» tras</dt><dd>" + r.min_sin_datos + " min sin lecturas" + nota + "</dd></div>" +
    "<div><dt>Sensor</dt><dd>" + esc(equipo.device_id || "—") + "</dd></div>";
}
pintarParametros(Date.now());
montarExportarPDF(document.querySelector("[data-exportar]"), { datos, equipo, comercio: ctx.comercio });

// Valores de meta y alarma en la leyenda (no dentro de la gráfica)
document.querySelector("[data-leyenda-meta]").textContent = textoMeta(equipo);
document.querySelector("[data-leyenda-umbral]").textContent = textoAlarma(equipo);

/* ---------- Selector de rango ---------- */
// Lista desplegable; la elección se recuerda en este dispositivo
const CLAVE_RANGO = "rz-portal-rango";
const selectorRango = document.querySelector("[data-rango-select]");
let rango = "24h";
try { const guardado = localStorage.getItem(CLAVE_RANGO); if (RANGOS[guardado]) rango = guardado; } catch { /* modo privado */ }
selectorRango.value = rango;
selectorRango.addEventListener("change", () => {
  rango = selectorRango.value;
  try { localStorage.setItem(CLAVE_RANGO, rango); } catch { /* modo privado */ }
  pintar();
});

/* ---------- Eventos: alarmas + picos que no alarmaron ---------- */
function eventosHTML(alarmas, lecturas, desde, ahora) {
  const items = [];

  for (const a of alarmas) {
    const duracion = (a.fin ?? ahora) - a.inicio;
    const titulo = a.tipo === "sin_datos"
      ? "Sin datos: el sensor dejó de reportar"
      : "Temperatura alta · máxima " + formatTemp(a.valorMax);
    const nota = a.tipo === "sin_datos" ? "Posible corte de luz, falla de internet o del sensor." : "";
    items.push({
      t: a.inicio,
      html:
        '<li class="evento evento--' + (a.estado === "activa" ? "activa" : "alarma") + '">' +
          icono(a.tipo === "sin_datos" ? "wifioff" : "thermo") +
          "<div><p class=\"evento__titulo\">" + titulo + "</p>" +
          '<p class="evento__meta">' + formatFechaHora(a.inicio, ahora) + " · " + formatDuracion(duracion) +
            (a.fin === null ? " (en curso)" : "") + "</p>" +
          (nota ? '<p class="evento__meta">' + nota + "</p>" : "") +
          "</div>" + estadoAlarmaHTML(a.estado) +
        "</li>"
    });
  }

  // Períodos en que el equipo estuvo apagado (justifican el faltante de datos)
  for (const p of equipo.pausas || []) {
    if (p.fin !== null && p.fin < desde) continue;
    items.push({
      t: p.inicio,
      html:
        '<li class="evento evento--pausa">' + icono("power") +
          '<div><p class="evento__titulo">Monitoreo apagado · ' + esc(p.motivo) + "</p>" +
          '<p class="evento__meta">' + formatFechaHora(p.inicio, ahora) + " · " + formatDuracion((p.fin ?? ahora) - p.inicio) +
            (p.fin === null ? " (sigue apagado)" : "") + "</p>" +
          '<p class="evento__meta">En este período no se guardan lecturas ni hay alarmas.</p></div>' +
          '<span class="alarma-estado alarma-estado--info">' + icono("power", "icon--sm") + (p.fin === null ? "Apagado" : "Justificado") + "</span>" +
        "</li>"
    });
  }

  for (const ex of excursiones(reglasVigentes(equipo, ahora), lecturas)) {
    if (ex.alarma || ex.inicio < desde) continue;
    items.push({
      t: ex.inicio,
      html:
        '<li class="evento evento--pico">' + icono("door") +
          '<div><p class="evento__titulo">Pico breve sobre el umbral · máxima ' + formatTemp(ex.valorMax) + "</p>" +
          '<p class="evento__meta">' + formatFechaHora(ex.inicio, ahora) + " · " +
            (ex.ultimo > ex.inicio ? formatDuracion(ex.ultimo - ex.inicio) : "1 lectura") + " sobre " + formatTemp(equipo.umbral_alarma) + "</p>" +
          '<p class="evento__meta">No generó alarma: duró menos de ' + equipo.min_persistencia + " min (por ejemplo, una puerta abierta).</p></div>" +
          '<span class="alarma-estado alarma-estado--info">' + icono("check", "icon--sm") + "Sin alarma</span>" +
        "</li>"
    });
  }

  if (!items.length) return '<p class="vacio-texto">Sin eventos en ' + NOMBRE_RANGO[rango] + ".</p>";
  return '<ul class="eventos">' + items.sort((a, b) => b.t - a.t).map((i) => i.html).join("") + "</ul>";
}

/* ---------- Dibujo ---------- */
const pintar = crearRepintado(async () => {
  const ahora = Date.now();
  const desde = ahora - RANGOS[rango];
  const [lecturas, todas] = await Promise.all([
    datos.getLecturas(equipo.id, desde, ahora),
    datos.listAlarmas({ desde: ahora - 30 * DIA })
  ]);
  const alarmas = todas.filter((a) => a.equipo_id === equipo.id && (a.fin === null || a.fin >= desde));

  // Estado actual
  pintarParametros(ahora);
  const est = estadoEquipo(equipo, lecturas, ahora);
  const abierta = alarmas.find((a) => a.fin === null);
  document.querySelector("[data-temp-actual]").textContent = est.ultima ? formatTemp(est.ultima.temp) : "—";
  document.querySelector("[data-estado]").innerHTML = estadoHTML(est.estado,
    est.pausa ? " · " + est.pausa.motivo + " · desde " + formatFechaHora(est.pausa.inicio, ahora) :
    abierta ? " · desde " + formatFechaHora(abierta.inicio, ahora) : est.vigilando ? " · pasó el límite, vigilando" : est.sobreMeta ? " · más caliente que lo ideal" : "");
  document.querySelector("[data-ultimo]").innerHTML = est.ultima
    ? ultimoDatoHTML(est.ultima.t, ahora)
    : "Todavía no hay lecturas";
  document.querySelector("[data-cabecera]").className =
    "equipo-cabecera equipo-cabecera--" + (alarmas.some((a) => a.estado === "activa") ? "alarma" : est.estado);

  // Estadísticas
  const s = estadisticas(lecturas, equipo);
  document.querySelector("[data-stats]").innerHTML =
    stat("Mínima", formatTemp(s.min)) +
    stat("Máxima", formatTemp(s.max)) +
    stat("Promedio", formatTemp(s.prom)) +
    stat("Tiempo en rango", s.pctEnRango === null ? "—" : formatNumero(s.pctEnRango) + " %");
  const periodo = NOMBRE_RANGO[rango].replace(/^\S+ /, ""); // sin el artículo
  document.querySelector("[data-stats-rango]").textContent = periodo.charAt(0).toUpperCase() + periodo.slice(1) + " · " + s.n + " lecturas";

  // Gráfica
  const canvas = document.getElementById("grafica");
  canvas.setAttribute("aria-label",
    "Gráfica de temperatura de " + NOMBRE_RANGO[rango] + ". Mínima " + formatTemp(s.min) +
    ", máxima " + formatTemp(s.max) + ". Umbral de alarma " + formatTemp(equipo.umbral_alarma) +
    ", meta " + formatTemp(equipo.meta) + ".");
  graficoTemperatura(canvas, { lecturas, equipo, desde, hasta: ahora, rango, pausas: equipo.pausas || [] });
  document.querySelector("[data-leyenda-pausa]").hidden =
    !(equipo.pausas || []).some((p) => p.inicio < ahora && (p.fin === null || p.fin > desde));

  document.querySelector("[data-eventos]").innerHTML = eventosHTML(alarmas, lecturas, desde, ahora);
  await revisarAlarmas(ctx, todas);
  document.getElementById("main").setAttribute("aria-busy", "false");
});

function stat(etiqueta, valor) {
  return '<div class="stat"><dt>' + etiqueta + "</dt><dd>" + valor + "</dd></div>";
}

await pintar();
datos.subscribe({ onLectura: pintar, onAlarma: pintar });
