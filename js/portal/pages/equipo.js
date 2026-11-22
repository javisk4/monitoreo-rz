/* Refrigeración RZ — equipo.html?id=... (detalle de un equipo) */

import {
  iniciarPortal, revisarAlarmas, crearRepintado, esc, icono,
  estadoHTML, estadoAlarmaHTML, limitesHTML, descripcionEquipo
} from "../ui.js";
import { estadoEquipo, excursiones } from "../rules.js";
import { estadisticas } from "../stats.js";
import { formatTemp, formatNumero, formatFechaHora, formatDuracion, formatHace } from "../format.js";
import { graficoTemperatura } from "../charts.js";

const MIN = 60 * 1000;
const DIA = 24 * 60 * MIN;
const RANGOS = { "12h": DIA / 2, "24h": DIA, "7d": 7 * DIA, "30d": 30 * DIA };
const NOMBRE_RANGO = { "12h": "últimas 12 horas", "24h": "últimas 24 horas", "7d": "últimos 7 días", "30d": "últimos 30 días" };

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
document.querySelector("[data-parametros]").innerHTML =
  "<div><dt>Alarma si supera</dt><dd>" + formatTemp(equipo.umbral_alarma) + "</dd></div>" +
  "<div><dt>Meta</dt><dd>≤ " + formatTemp(equipo.meta) + "</dd></div>" +
  "<div><dt>Tiempo antes de alarmar</dt><dd>" + equipo.min_persistencia + " min</dd></div>" +
  "<div><dt>Alarma «Sin datos» tras</dt><dd>" + equipo.min_sin_datos + " min sin lecturas</dd></div>" +
  "<div><dt>Sensor</dt><dd>" + esc(equipo.device_id || "—") + "</dd></div>";

/* ---------- Selector de rango ---------- */
let rango = "24h";
const botonesRango = document.querySelectorAll("[data-rango]");
botonesRango.forEach((b) => {
  b.addEventListener("click", () => {
    rango = b.dataset.rango;
    botonesRango.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    pintar();
  });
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

  for (const ex of excursiones(equipo, lecturas)) {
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

  if (!items.length) return '<p class="vacio-texto">Sin eventos en las ' + NOMBRE_RANGO[rango] + ".</p>";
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
  const est = estadoEquipo(equipo, lecturas, ahora);
  const abierta = alarmas.find((a) => a.fin === null);
  document.querySelector("[data-temp-actual]").textContent = est.ultima ? formatTemp(est.ultima.temp) : "—";
  document.querySelector("[data-estado]").innerHTML = estadoHTML(est.estado,
    abierta ? " · desde " + formatFechaHora(abierta.inicio, ahora) : est.vigilando ? " · sobre el umbral, vigilando" : est.sobreMeta ? " · sobre la meta" : "");
  document.querySelector("[data-ultimo]").textContent = est.ultima
    ? "Último dato: " + formatFechaHora(est.ultima.t, ahora) + " · " + formatHace(est.ultima.t, ahora)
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
  document.querySelector("[data-stats-rango]").textContent = NOMBRE_RANGO[rango] + " · " + s.n + " lecturas";

  // Gráfica
  const canvas = document.getElementById("grafica");
  canvas.setAttribute("aria-label",
    "Gráfica de temperatura de las " + NOMBRE_RANGO[rango] + ". Mínima " + formatTemp(s.min) +
    ", máxima " + formatTemp(s.max) + ". Umbral de alarma " + formatTemp(equipo.umbral_alarma) +
    ", meta " + formatTemp(equipo.meta) + ".");
  graficoTemperatura(canvas, { lecturas, equipo, desde, hasta: ahora, rango });

  document.querySelector("[data-eventos]").innerHTML = eventosHTML(alarmas, lecturas, desde, ahora);
  await revisarAlarmas(ctx, todas);
  document.getElementById("main").setAttribute("aria-busy", "false");
});

function stat(etiqueta, valor) {
  return '<div class="stat"><dt>' + etiqueta + "</dt><dd>" + valor + "</dd></div>";
}

await pintar();
datos.subscribe({ onLectura: pintar, onAlarma: pintar });
