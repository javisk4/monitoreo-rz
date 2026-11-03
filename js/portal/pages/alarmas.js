/* Refrigeración RZ — alarmas.html */

import {
  iniciarPortal, revisarAlarmas, crearRepintado, aviso, esc, icono,
  estadoAlarmaHTML, tipoAlarmaTexto
} from "../ui.js";
import { formatTemp, formatFechaHora, formatDuracion } from "../format.js";

const DIA = 24 * 60 * 60 * 1000;

const ctx = await iniciarPortal();
const { datos, equipos } = ctx;

const filtro = document.getElementById("filtro-equipo");
filtro.insertAdjacentHTML("beforeend",
  equipos.map((e) => '<option value="' + esc(e.id) + '">' + esc(e.nombre) + "</option>").join(""));
filtro.addEventListener("change", () => pintar());

const contAbiertas = document.querySelector("[data-abiertas]");
const contHistorial = document.querySelector("[data-historial]");

function alarmaHTML(a, ahora) {
  const eq = ctx.equiposPorId.get(a.equipo_id);
  const duracion = (a.fin ?? ahora) - a.inicio;
  return (
    '<li class="alarma alarma--' + a.estado + '">' +
      '<div class="alarma__icono">' + icono(a.tipo === "sin_datos" ? "wifioff" : "thermo") + "</div>" +
      '<div class="alarma__cuerpo">' +
        '<div class="alarma__cabecera">' +
          "<h3>" + tipoAlarmaTexto(a.tipo) + " · " + esc(eq ? eq.nombre : "Equipo") + "</h3>" +
          estadoAlarmaHTML(a.estado) +
        "</div>" +
        '<dl class="alarma__datos">' +
          "<div><dt>Inicio</dt><dd>" + formatFechaHora(a.inicio, ahora) + "</dd></div>" +
          "<div><dt>Duración</dt><dd>" + formatDuracion(duracion) + (a.fin === null ? " (en curso)" : "") + "</dd></div>" +
          (a.valorMax !== null ? "<div><dt>Máxima</dt><dd>" + formatTemp(a.valorMax) + "</dd></div>" : "") +
          (a.fin !== null ? "<div><dt>Fin</dt><dd>" + formatFechaHora(a.fin, ahora) + "</dd></div>" : "") +
        "</dl>" +
        (a.tipo === "sin_datos" && a.fin === null
          ? '<p class="alarma__nota">El sensor dejó de reportar. Puede ser un corte de luz, una falla de internet o del equipo: revisa en sitio.</p>' : "") +
        (a.revisada_en
          ? '<p class="alarma__nota">' + icono("check", "icon--sm") + "Revisada por " + esc(a.revisada_por) + " · " + formatFechaHora(a.revisada_en, ahora) + "</p>" : "") +
        (a.estado === "activa"
          ? '<button type="button" class="btn btn--primary" data-reconocer="' + esc(a.id) + '">' + icono("check") + "Marcar como revisada</button>" : "") +
      "</div>" +
    "</li>"
  );
}

function listaHTML(alarmas, ahora, vacio) {
  if (!alarmas.length) return '<p class="vacio-texto">' + icono("shield", "icon--sm") + vacio + "</p>";
  return '<ul class="alarmas">' + alarmas.map((a) => alarmaHTML(a, ahora)).join("") + "</ul>";
}

const pintar = crearRepintado(async () => {
  const ahora = Date.now();
  const todas = await datos.listAlarmas({ desde: ahora - 30 * DIA });
  const visibles = todas.filter((a) => !filtro.value || a.equipo_id === filtro.value);

  // Primero las activas (sin revisar), luego las revisadas que siguen en curso
  const abiertas = visibles.filter((a) => a.fin === null)
    .sort((a, b) => (a.estado === "activa" ? 0 : 1) - (b.estado === "activa" ? 0 : 1) || b.inicio - a.inicio);
  const historial = visibles.filter((a) => a.fin !== null);

  document.querySelector("[data-n-abiertas]").textContent = abiertas.length;
  document.querySelector("[data-n-historial]").textContent = historial.length;
  contAbiertas.innerHTML = listaHTML(abiertas, ahora, "No hay alarmas en curso. Todo está en orden.");
  contHistorial.innerHTML = listaHTML(historial, ahora, "No hubo alarmas en los últimos 30 días.");

  await revisarAlarmas(ctx, todas);
  document.getElementById("main").setAttribute("aria-busy", "false");
});

// "Marcar como revisada": deja de avisar, pero la alarma queda en el historial
document.addEventListener("click", async (e) => {
  const boton = e.target.closest("[data-reconocer]");
  if (!boton) return;
  boton.disabled = true;
  try {
    await datos.reconocerAlarma(boton.dataset.reconocer);
    aviso("Alarma marcada como revisada. No volverá a avisar y queda guardada en el historial.");
    await pintar();
  } catch (err) {
    aviso(err.message, "info");
    boton.disabled = false;
  }
});

await pintar();
datos.subscribe({ onLectura: pintar, onAlarma: pintar });
