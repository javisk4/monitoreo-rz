/* Refrigeración RZ — portal.html (panel principal) */

import {
  iniciarPortal, revisarAlarmas, montarPanelDemo, crearRepintado,
  esc, icono, estadoHTML, limitesHTML, descripcionEquipo, tipoAlarmaTexto, ultimoDatoHTML
} from "../ui.js";
import { estadoEquipo } from "../rules.js";
import { formatTemp, formatHora, formatHace, formatFechaHora } from "../format.js";
import { minigrafica } from "../charts.js";
import { montarBotonAvisos } from "../push.js";

const DIA = 24 * 60 * 60 * 1000;

const ctx = await iniciarPortal();
const { datos, equipos } = ctx;

const contEquipos = document.querySelector("[data-equipos]");
const contBanner = document.querySelector("[data-banner-alarmas]");
const resumen = document.querySelector("[data-resumen]");

montarBotonAvisos(document.querySelector("[data-avisos]"), datos, ctx.config);
montarPanelDemo(document.querySelector("[data-panel-demo]"), datos);

function tarjeta(equipo, lecturas, alarmasEquipo, ahora) {
  const est = estadoEquipo(equipo, lecturas, ahora);
  const abiertas = alarmasEquipo.filter((a) => a.fin === null);
  const activa = abiertas.find((a) => a.estado === "activa");
  const revisada = abiertas.find((a) => a.estado === "reconocida");

  // Rojo solo si hay una alarma activa (sin revisar)
  const variante = est.estado === "pausa" ? "pausa" : activa ? "alarma" : revisada ? "revisada" : est.estado === "ok" ? "ok" : "atencion";

  let detalle = "";
  const abierta = activa || revisada;
  if (est.pausa) detalle = " · " + est.pausa.motivo + " · desde " + formatFechaHora(est.pausa.inicio, ahora);
  else if (abierta) detalle = " · desde " + formatHora(abierta.inicio) + (revisada && !activa ? " · revisada" : "");
  else if (est.vigilando) detalle = " · pasó el límite, vigilando";
  else if (est.sobreMeta) detalle = " · más caliente que lo ideal";

  const ultima = est.ultima;
  return (
    '<article class="equipo-card equipo-card--' + variante + '">' +
      '<a class="equipo-card__link" href="equipo.html?id=' + encodeURIComponent(equipo.id) + '">' +
        '<div class="equipo-card__head">' +
          "<h2>" + esc(equipo.nombre) + "</h2>" +
          '<span class="equipo-card__tipo">' + esc(descripcionEquipo(equipo)) + "</span>" +
        "</div>" +
        '<p class="equipo-card__temp' + (est.estado === "sin_datos" ? " is-viejo" : "") + '">' +
          '<span class="sr-only">Temperatura ' + (est.estado === "sin_datos" ? "del último dato" : "actual") + ": </span>" +
          (ultima ? formatTemp(ultima.temp) : "—") +
        "</p>" +
        '<p class="equipo-card__estado">' + estadoHTML(est.estado, detalle) + "</p>" +
        '<p class="limites">' + limitesHTML(equipo) + "</p>" +
        minigrafica(lecturas, equipo, ahora - DIA, ahora) +
        '<p class="equipo-card__dato">' + icono("clock", "icon--sm") +
          '<span class="ultimo-dato">' + (ultima ? ultimoDatoHTML(ultima.t, ahora) : "Todavía no hay lecturas") + "</span>" +
        "</p>" +
        '<span class="equipo-card__ver">Ver detalle ' + icono("arrow", "icon--sm") + "</span>" +
      "</a>" +
    "</article>"
  );
}

function banner(activas, ahora) {
  if (!activas.length) return "";
  const items = activas.map((a) => {
    const eq = ctx.equiposPorId.get(a.equipo_id);
    return "<li><strong>" + esc(eq.nombre) + ":</strong> " + tipoAlarmaTexto(a.tipo).toLowerCase() +
      " desde " + formatFechaHora(a.inicio, ahora) + "</li>";
  }).join("");
  return (
    '<div class="banner-alarma" role="alert">' +
      icono("alert", "icon--lg") +
      "<div><h2>" + (activas.length === 1 ? "Hay 1 alarma activa" : "Hay " + activas.length + " alarmas activas") + "</h2>" +
      "<ul>" + items + "</ul>" +
      '<a class="btn btn--light" href="alarmas.html">Revisar alarmas</a></div>' +
    "</div>"
  );
}

const pintar = crearRepintado(async () => {
  const ahora = Date.now();
  const [alarmas, ...lecturasPorEquipo] = await Promise.all([
    datos.listAlarmas({ desde: ahora - DIA }),
    ...equipos.map((eq) => datos.getLecturas(eq.id, ahora - DIA, ahora))
  ]);

  contEquipos.innerHTML = equipos
    .map((eq, i) => tarjeta(eq, lecturasPorEquipo[i], alarmas.filter((a) => a.equipo_id === eq.id), ahora))
    .join("");

  const activas = alarmas.filter((a) => a.estado === "activa");
  const enCurso = alarmas.filter((a) => a.estado === "reconocida").length;
  resumen.innerHTML =
    icono("snow", "icon--sm") + equipos.length + (equipos.length === 1 ? " equipo" : " equipos") + " · " +
    (activas.length
      ? '<strong class="resumen-alarma">' + activas.length + (activas.length === 1 ? " alarma activa" : " alarmas activas") + "</strong>"
      : "sin alarmas activas") +
    (enCurso ? " · " + enCurso + (enCurso === 1 ? " revisada en curso" : " revisadas en curso") : "");
  contBanner.innerHTML = banner(activas, ahora);

  await revisarAlarmas(ctx, alarmas);
  document.getElementById("main").setAttribute("aria-busy", "false");
});

await pintar();
datos.subscribe({ onLectura: pintar, onAlarma: pintar });
