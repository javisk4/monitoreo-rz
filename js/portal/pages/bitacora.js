/* Refrigeración RZ — bitacora.html (registro diario de temperaturas) */

import {
  iniciarPortal, revisarAlarmas, crearRepintado, esc, icono, limitesHTML,
  descripcionEquipo, tipoAlarmaTexto
} from "../ui.js";
import {
  formatNumero, formatFechaCorta, formatHora, formatDuracion,
  partesCR, inicioDiaCR, claveDiaCR
} from "../format.js";
import { HORAS_REFERENCIA } from "../stats.js";

const DIA = 24 * 60 * 60 * 1000;

const ctx = await iniciarPortal();
const { datos, equipos, comercio } = ctx;

const filtroEquipo = document.getElementById("bitacora-equipo");
const filtroPeriodo = document.getElementById("bitacora-periodo");
filtroEquipo.insertAdjacentHTML("beforeend",
  equipos.map((e) => '<option value="' + esc(e.id) + '">' + esc(e.nombre) + "</option>").join(""));
[filtroEquipo, filtroPeriodo].forEach((s) => s.addEventListener("change", () => pintar()));

let ultimoResultado = null; // para exportar exactamente lo que se ve

function periodo(ahora) {
  if (filtroPeriodo.value === "mes") {
    const p = partesCR(ahora);
    return { desde: inicioDiaCR(Date.UTC(p.anio, p.mes - 1, 1, 12)), hasta: ahora };
  }
  const dias = Number(filtroPeriodo.value);
  return { desde: inicioDiaCR(ahora - (dias - 1) * DIA), hasta: ahora };
}

function observaciones(fila) {
  if (fila.observaciones) return fila.observaciones;
  // Primero, los períodos apagados: justifican el faltante de datos
  const pausas = (fila.pausas || []).map((p) =>
    "Fuera de servicio " + formatHora(p.inicio) + "–" + (p.fin !== null ? formatHora(p.fin) : "en curso") + ": " + p.motivo);
  const alarmas = fila.alarmas.map((a) =>
    tipoAlarmaTexto(a.tipo) + " " + formatHora(a.inicio) +
    (a.fin !== null ? " (" + formatDuracion(a.fin - a.inicio) + ")" : " (en curso)"));
  const texto = pausas.concat(alarmas).join("; ");
  if (!fila.n) return texto || "Sin lecturas";
  return texto;
}

// Celda de temperatura: marca con texto (no solo color) si supera el umbral
function celdaTemp(valor, equipo) {
  if (valor === null) return '<td class="num">—</td>';
  const fuera = valor > equipo.umbral_alarma;
  return '<td class="num' + (fuera ? " fuera" : "") + '">' + formatNumero(valor) +
    (fuera ? '<span class="sr-only"> (fuera de rango)</span><span aria-hidden="true">*</span>' : "") + "</td>";
}

function tablaHTML(equipo, filas, ahora, textoPeriodo) {
  const hoy = claveDiaCR(ahora);
  const cuerpo = filas.map((f) =>
    "<tr>" +
      '<th scope="row">' + formatFechaCorta(f.inicio) + (f.fecha === hoy ? ' <span class="parcial">(hoy, parcial)</span>' : "") + "</th>" +
      celdaTemp(f.min, equipo) + celdaTemp(f.max, equipo) + celdaTemp(f.prom, equipo) +
      f.referencias.map((r) => celdaTemp(r.temp, equipo)).join("") +
      '<td class="num">' + (f.n ? f.minutosFuera + " min" : "—") + "</td>" +
      "<td>" + esc(observaciones(f)) + "</td>" +
    "</tr>"
  ).join("");

  return (
    '<section class="bitacora-equipo">' +
      // Encabezado que solo aparece al imprimir: cada equipo sale en su propia hoja
      '<div class="print-only print-encabezado">' +
        "<h1>Registro diario de temperaturas</h1>" +
        "<dl>" +
          "<dt>Comercio:</dt><dd>" + esc(comercio.nombre) + "</dd>" +
          "<dt>Equipo:</dt><dd>" + esc(equipo.nombre) + "</dd>" +
          "<dt>Período:</dt><dd>" + esc(textoPeriodo) + "</dd>" +
          "<dt>Generado:</dt><dd>" + formatFechaCorta(ahora) + ", " + formatHora(ahora) + " · Portal Refrigeración RZ</dd>" +
        "</dl>" +
      "</div>" +
      '<div class="bitacora-equipo__cabecera">' +
        "<h2>" + esc(equipo.nombre) + "</h2>" +
        "<p>" + esc(descripcionEquipo(equipo)) + "</p>" +
        '<p class="limites">' + limitesHTML(equipo) + "</p>" +
      "</div>" +
      '<div class="tabla-scroll" tabindex="0" role="region" aria-label="Bitácora de ' + esc(equipo.nombre) + '">' +
        '<table class="tabla-bitacora">' +
          "<caption class=\"sr-only\">Registro diario de temperaturas de " + esc(equipo.nombre) + " (°C)</caption>" +
          "<thead><tr>" +
            '<th scope="col">Fecha</th><th scope="col">Mín.</th><th scope="col">Máx.</th><th scope="col">Prom.</th>' +
            HORAS_REFERENCIA.map((r) => '<th scope="col">' + r.etiqueta + "</th>").join("") +
            '<th scope="col">Fuera de rango</th><th scope="col">Observaciones</th>' +
          "</tr></thead>" +
          "<tbody>" + cuerpo + "</tbody>" +
        "</table>" +
      "</div>" +
      '<p class="nota-tabla">Temperaturas en °C. * = por encima del umbral de alarma. Lecturas de referencia: la más cercana a cada hora (±10 min).</p>' +
      '<div class="print-only"><div class="firma">' +
        "<div>Nombre del responsable</div><div>Firma</div><div>Fecha de revisión</div>" +
      "</div></div>" +
    "</section>"
  );
}

const pintar = crearRepintado(async () => {
  const ahora = Date.now();
  const { desde, hasta } = periodo(ahora);
  const elegidos = filtroEquipo.value ? equipos.filter((e) => e.id === filtroEquipo.value) : equipos;

  const resultados = await Promise.all(elegidos.map(async (equipo) => ({
    equipo,
    filas: await datos.getBitacora(equipo.id, desde, hasta)
  })));
  ultimoResultado = { desde, hasta, resultados };

  const textoPeriodo = "Del " + formatFechaCorta(desde) + " al " + formatFechaCorta(hasta);
  document.querySelector("[data-tablas]").innerHTML =
    resultados.map((r) => tablaHTML(r.equipo, r.filas, ahora, textoPeriodo)).join("");
  document.querySelector("[data-periodo-texto]").textContent = textoPeriodo;

  await revisarAlarmas(ctx, await datos.listAlarmas({ desde: ahora - DIA }));
  document.getElementById("main").setAttribute("aria-busy", "false");
});

/* ---------- Exportar CSV (Excel en español: separador ";" y coma decimal) ---------- */
function numCSV(v) {
  return v === null || v === undefined ? "" : v.toFixed(1).replace(".", ",");
}
function campoCSV(texto) {
  const t = String(texto ?? "");
  return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}

document.getElementById("exportar-csv").addEventListener("click", () => {
  if (!ultimoResultado) return;
  const lineas = [[
    "Fecha", "Equipo", "Mínima (°C)", "Máxima (°C)", "Promedio (°C)",
    ...HORAS_REFERENCIA.map((r) => "Lectura " + r.etiqueta + " (°C)"),
    "Minutos fuera de rango", "Lecturas", "Umbral de alarma (°C)", "Meta (°C)", "Observaciones"
  ]];
  for (const { equipo, filas } of ultimoResultado.resultados) {
    for (const f of filas) {
      lineas.push([
        formatFechaCorta(f.inicio), equipo.nombre, numCSV(f.min), numCSV(f.max), numCSV(f.prom),
        ...f.referencias.map((r) => numCSV(r.temp)),
        f.n ? f.minutosFuera : "", f.n, numCSV(equipo.umbral_alarma), numCSV(equipo.meta), observaciones(f)
      ]);
    }
  }
  const csv = "﻿" + lineas.map((l) => l.map(campoCSV).join(";")).join("\r\n");
  const enlace = document.createElement("a");
  enlace.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  enlace.download = "bitacora-temperaturas-" + claveDiaCR(ultimoResultado.desde) + "-a-" + claveDiaCR(ultimoResultado.hasta) + ".csv";
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
});

document.getElementById("imprimir").addEventListener("click", () => window.print());

await pintar();
datos.subscribe({ onAlarma: pintar });
