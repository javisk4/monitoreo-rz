/* =========================================================
   Refrigeración RZ — Reporte PDF del historial de un equipo
   Botón «Exportar PDF» en equipo.html → diálogo con calendario,
   selectores de hora y contenido (con o sin tabla) → descarga un PDF
   en A4 horizontal con:
   encabezado (logo, teléfono, correo) · cliente · equipo · período ·
   fecha de generación · resumen · gráfica · alarmas · tabla de
   lecturas (todas o una por intervalo elegido; la gráfica también).

   El PDF se arma en el navegador (jsPDF), sin servidor. Las
   librerías se descargan solo al generar el primer reporte.
   ========================================================= */

import { estadisticas } from "./stats.js";
import { formatTemp, formatFechaCorta, formatHora, partesCR, formatDuracion } from "./format.js";
import { graficoTemperatura } from "./charts.js";

const MIN = 60 * 1000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;
const RETENCION = 30 * DIA;
const DESFASE_CR = 6 * HORA; // Costa Rica: UTC−6 todo el año
const LIB_PDF = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
const LIB_TABLAS = "https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js";
const NEGOCIO = { nombre: "Refrigeración RZ", telefono: "7173-8080", correo: "refrigeracionrz.cr@gmail.com" };
const AZUL = [27, 42, 74], ROJO = [179, 54, 42], GRIS = [91, 100, 117];

/* ---------- Utilidades ---------- */
const scripts = new Map();
function cargarScript(url) {
  if (!scripts.has(url)) {
    scripts.set(url, new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = url; s.onload = resolve; s.onerror = () => reject(new Error("No se pudo descargar " + url));
      document.head.appendChild(s);
    }));
  }
  return scripts.get(url);
}

/** Imagen reducida al tamaño que se imprime (el logo original pesa mucho dentro del PDF),
    con las esquinas redondeadas (las esquinas quedan blancas, como la hoja). */
async function imagenReducida(url, anchoPx, radioPx = 22) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const lienzo = document.createElement("canvas");
  lienzo.width = anchoPx;
  lienzo.height = Math.round(anchoPx * img.naturalHeight / img.naturalWidth);
  const c = lienzo.getContext("2d");
  c.fillStyle = "#fff";
  c.fillRect(0, 0, lienzo.width, lienzo.height);
  c.beginPath();
  c.roundRect(0, 0, lienzo.width, lienzo.height, radioPx);
  c.clip();
  c.drawImage(img, 0, 0, lienzo.width, lienzo.height);
  return lienzo.toDataURL("image/jpeg", 0.9); // el logo tiene fondo azul: JPEG sirve y pesa poco
}

// La fuente del PDF no tiene el signo "−" ni espacios especiales
const pdf = (t) => String(t).replace(/−/g, "-").replace(/[  ]/g, " ");
const temp = (v) => pdf(formatTemp(v));
const fechaHora = (ms) => formatFechaCorta(ms) + " " + pdf(formatHora(ms));

/** Instante (ms) desde fecha "AAAA-MM-DD", hora 1–12, minuto y a. m./p. m., en hora de Costa Rica. */
function instanteCR(fecha, h12, minuto, ampm) {
  const [a, m, d] = fecha.split("-").map(Number);
  const h24 = (Number(h12) % 12) + (ampm === "pm" ? 12 : 0);
  return Date.UTC(a, m - 1, d, h24, Number(minuto)) + DESFASE_CR;
}

/** Llena los campos de un "momento" (fecha + hora + minuto + a. m./p. m.) con un instante. */
function ponerMomento(campos, ms) {
  const p = partesCR(ms);
  campos.fecha.value = p.anio + "-" + String(p.mes).padStart(2, "0") + "-" + String(p.dia).padStart(2, "0");
  campos.hora.value = String(p.hora % 12 === 0 ? 12 : p.hora % 12);
  campos.minuto.value = String(Math.floor(p.minuto / 5) * 5).padStart(2, "0");
  campos.ampm.value = p.hora < 12 ? "am" : "pm";
}
const leerMomento = (c) => instanteCR(c.fecha.value, c.hora.value, c.minuto.value, c.ampm.value);

/** Ícono de WhatsApp (el mismo del sitio, js/main.js) como imagen para el PDF. */
const RUTA_WHATSAPP = "M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.08-.3-.15-1.26-.47-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.07c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.7.63.71.22 1.36.19 1.87.12.57-.09 1.76-.72 2-1.41.25-.7.25-1.29.18-1.42-.08-.12-.28-.2-.57-.34m-5.42 7.4h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.89-9.88 2.64 0 5.12 1.03 6.99 2.9a9.83 9.83 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.89 9.88m8.41-18.3A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.88 11.88 0 0 0 5.69 1.45h.01c6.55 0 11.89-5.34 11.89-11.89a11.82 11.82 0 0 0-3.48-8.41z";
async function iconoWhatsApp(tamPx = 96) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="' + tamPx + '" height="' + tamPx + '">' +
    '<path fill="#25D366" d="' + RUTA_WHATSAPP + '"/></svg>';
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await img.decode();
  const lienzo = document.createElement("canvas");
  lienzo.width = lienzo.height = tamPx;
  lienzo.getContext("2d").drawImage(img, 0, 0, tamPx, tamPx);
  return lienzo.toDataURL("image/png");
}

/* ---------- Diálogo ---------- */
export function montarExportarPDF(boton, { datos, equipo, comercio }) {
  const dialogo = document.getElementById("dialogo-reporte");
  const form = document.getElementById("form-reporte");
  const salida = document.getElementById("reporte-estado");
  if (!boton || !dialogo) return;

  // Opciones de hora y minuto
  form.querySelectorAll("[data-hora]").forEach((s) => {
    s.innerHTML = Array.from({ length: 12 }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + "</option>").join("");
  });
  form.querySelectorAll("[data-minuto]").forEach((s) => {
    s.innerHTML = Array.from({ length: 12 }, (_, i) => { const m = String(i * 5).padStart(2, "0"); return '<option value="' + m + '">' + m + "</option>"; }).join("");
  });
  const momento = (q) => ({
    fecha: form.querySelector(q + " [data-fecha]"), hora: form.querySelector(q + " [data-hora]"),
    minuto: form.querySelector(q + " [data-minuto]"), ampm: form.querySelector(q + " [data-ampm]")
  });
  const desde = momento("[data-momento=desde]"), hasta = momento("[data-momento=hasta]");

  function rango(desdeMs, hastaMs) { ponerMomento(desde, desdeMs); ponerMomento(hasta, hastaMs); estado(""); actualizarEstimado(); }

  // "La tabla tendrá unas N filas (≈ M páginas)"; el intervalo solo aplica si hay tabla
  const estimado = form.querySelector("[data-estimado]");
  function actualizarEstimado() {
    const conTabla = form.elements.contenido.value !== "grafica";
    const iv = Number(form.elements.intervalo.value);
    if (!conTabla) {
      estimado.textContent = iv ? "La gráfica mostrará una lectura cada " + (iv === 60 ? "hora" : iv + " min") + "." : "La gráfica mostrará todas las lecturas.";
      return;
    }
    if (!desde.fecha.value || !hasta.fecha.value) return;
    const filas = filasEstimadas(leerMomento(desde), Math.min(leerMomento(hasta), Date.now()), Number(form.elements.intervalo.value));
    estimado.textContent = filas ? "La tabla tendrá unas " + filas + " filas (≈ " + Math.max(1, Math.ceil(filas / 24)) + (filas > 24 ? " páginas)." : " página).") : "";
  }
  form.addEventListener("change", actualizarEstimado);
  const ahoraRedondeado = () => Math.ceil(Date.now() / (5 * MIN)) * 5 * MIN;
  const inicioHoy = () => instanteCR(...(() => { const p = partesCR(Date.now()); return [p.anio + "-" + p.mes + "-" + p.dia, 12, 0, "am"]; })());
  const atajos = {
    hoy: () => rango(inicioHoy(), ahoraRedondeado()),
    ayer: () => rango(inicioHoy() - DIA, inicioHoy()),
    "24h": () => rango(ahoraRedondeado() - DIA, ahoraRedondeado()),
    "7d": () => rango(ahoraRedondeado() - 7 * DIA, ahoraRedondeado()),
    "30d": () => rango(ahoraRedondeado() - RETENCION + 5 * MIN, ahoraRedondeado())
  };
  form.querySelectorAll("[data-atajo]").forEach((b) => b.addEventListener("click", () => atajos[b.dataset.atajo]()));

  function estado(texto, tipo) {
    salida.className = "form-status" + (tipo ? " is-" + tipo : "");
    salida.textContent = texto;
  }

  boton.addEventListener("click", () => {
    document.querySelector("[data-reporte-equipo]").textContent = equipo.nombre + " · " + comercio.nombre;
    atajos["24h"]();
    try {
      const c = localStorage.getItem("rz-reporte-contenido"); if (c) form.elements.contenido.value = c;
      const iv = localStorage.getItem("rz-reporte-intervalo"); if (iv !== null) form.elements.intervalo.value = iv;
    } catch { /* modo privado */ }
    actualizarEstimado();
    dialogo.showModal();
  });
  form.querySelector("[data-cancelar]").addEventListener("click", () => dialogo.close());

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = leerMomento(desde), h = leerMomento(hasta), ahora = Date.now();
    if (!desde.fecha.value || !hasta.fecha.value) return estado("Elija las dos fechas en el calendario.", "error");
    if (h <= d) return estado("La fecha y hora final debe ser posterior a la inicial.", "error");
    if (d < ahora - RETENCION - 10 * MIN) return estado("Solo se guardan los últimos 30 días de lecturas. Elija un inicio más reciente (para meses anteriores use la Bitácora).", "error");
    if (d > ahora) return estado("La fecha inicial todavía no ha ocurrido.", "error");

    const enviar = form.querySelector("[type=submit]");
    enviar.disabled = true;
    try {
      estado("Preparando el reporte…");
      const conTabla = form.elements.contenido.value !== "grafica";
      const intervaloMin = Number(form.elements.intervalo.value);
      try {
        localStorage.setItem("rz-reporte-contenido", form.elements.contenido.value);
        localStorage.setItem("rz-reporte-intervalo", form.elements.intervalo.value);
      } catch { /* modo privado */ }
      const nombreArchivo = await generarPDF({ datos, equipo, comercio, desde: d, hasta: Math.min(h, ahora), conTabla, intervaloMin }, estado);
      estado("Listo: se descargó «" + nombreArchivo + "».", "ok");
    } catch (err) {
      console.error(err);
      estado(err.message || "No se pudo generar el reporte.", "error");
    } finally {
      enviar.disabled = false;
    }
  });
}

/* ---------- Gráfica como imagen ---------- */
async function graficaComoImagen(lecturas, equipo, desde, hasta, proporcion = 0.36, pausas = []) {
  const caja = document.createElement("div");
  const anchoPx = 1300, altoPx = Math.round(anchoPx * proporcion); // misma forma que el espacio en la página
  caja.style.cssText = "position:fixed;left:-10000px;top:0;width:" + anchoPx + "px;height:" + altoPx + "px;background:#fff";
  const lienzo = document.createElement("canvas");
  caja.appendChild(lienzo);
  document.body.appendChild(caja);
  const dur = hasta - desde;
  const rango = dur <= HORA ? "1h" : dur <= 4 * HORA ? "4h" : dur <= 12 * HORA ? "12h" : dur <= DIA ? "24h" : dur <= 7 * DIA ? "7d" : "30d";
  const grafica = graficoTemperatura(lienzo, { lecturas, equipo, desde, hasta, rango, pausas });
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const imagen = lienzo.toDataURL("image/png");
  grafica.destroy();
  caja.remove();
  return imagen;
}

/* ---------- Tabla con intervalo elegido (cada 10, 15, 20, 30 o 60 min) ----------
   En cada horario (1:00, 1:20, 1:40…) se muestra la lectura más cercana y la
   MÁXIMA del intervalo, para que un pico entre dos horarios no quede oculto. */
function filasMuestreo(lecturas, equipo, intervaloMin, desde, hasta) {
  const apagado = (t) => (equipo.pausas || []).some((p) => p.inicio <= t && (p.fin === null || p.fin > t));
  const iv = intervaloMin * MIN;
  const filas = [], altas = [];
  let j = 0;
  for (let s = Math.ceil(desde / iv) * iv; s <= hasta; s += iv) {
    const ini = s - iv / 2, fin = s + iv / 2;
    while (j < lecturas.length && lecturas[j].t < ini) j++;
    let cercana = null, max = -Infinity;
    for (let k = j; k < lecturas.length && lecturas[k].t < fin; k++) {
      const l = lecturas[k];
      if (!cercana || Math.abs(l.t - s) < Math.abs(cercana.t - s)) cercana = l;
      if (l.temp > max) max = l.temp;
    }
    if (!cercana) {
      filas.push([formatFechaCorta(s), pdf(formatHora(s)), "-", "-", apagado(s) ? "Monitoreo apagado" : "Sin datos del sensor"]);
      altas.push(false);
      continue;
    }
    const estadoMax = max > equipo.umbral_alarma ? "Sobre la alarma" : max > equipo.meta ? "Más caliente que lo ideal" : "OK";
    filas.push([formatFechaCorta(s), pdf(formatHora(s)), temp(cercana.temp), temp(max), estadoMax]);
    altas.push(max > equipo.umbral_alarma);
  }
  return {
    titulo: "Lecturas cada " + (intervaloMin === 60 ? "hora" : intervaloMin + " min") + " (lectura más cercana a cada horario y máxima del intervalo)",
    cabeza: ["Fecha", "Hora", "Temperatura", "Máxima del intervalo", "Estado"],
    filas,
    alta: (fila, i) => altas[i]
  };
}

/** Una lectura por intervalo (la más cercana a cada horario), para la gráfica. */
function muestrear(lecturas, intervaloMin, desde, hasta) {
  const iv = intervaloMin * MIN, salida = [];
  let j = 0;
  for (let s = Math.ceil(desde / iv) * iv; s <= hasta; s += iv) {
    while (j < lecturas.length && lecturas[j].t < s - iv / 2) j++;
    let cercana = null;
    for (let k = j; k < lecturas.length && lecturas[k].t < s + iv / 2; k++) {
      if (!cercana || Math.abs(lecturas[k].t - s) < Math.abs(cercana.t - s)) cercana = lecturas[k];
    }
    if (cercana) salida.push(cercana);
  }
  return salida;
}

/** Cuántas filas tendrá la tabla (para avisar antes de descargar). */
export function filasEstimadas(desde, hasta, intervaloMin) {
  const dur = hasta - desde;
  if (dur <= 0) return 0;
  if (intervaloMin > 0) return Math.floor(dur / (intervaloMin * MIN)) + 1;
  const lecturas = Math.floor(dur / (5 * MIN)) + 1;
  return lecturas <= 600 ? lecturas : dur <= 4 * DIA ? Math.ceil(dur / HORA) : Math.ceil(dur / DIA);
}

/* ---------- Tabla automática: el nivel de detalle depende del período ---------- */
function filasTabla(lecturas, equipo) {
  const estadoLectura = (t) => (t > equipo.umbral_alarma ? "Sobre la alarma" : t > equipo.meta ? "Más caliente que lo ideal" : "OK");
  if (lecturas.length <= 600) {
    return {
      titulo: "Lecturas (cada lectura)",
      cabeza: ["Fecha", "Hora", "Temperatura", "Estado"],
      filas: lecturas.map((l) => [formatFechaCorta(l.t), pdf(formatHora(l.t)), temp(l.temp), estadoLectura(l.temp)]),
      alta: (fila, i) => lecturas[i].temp > equipo.umbral_alarma
    };
  }
  const porHora = lecturas[lecturas.length - 1].t - lecturas[0].t <= 4 * DIA;
  const bloque = porHora ? HORA : DIA;
  const grupos = new Map();
  for (const l of lecturas) {
    const clave = porHora ? Math.floor(l.t / HORA) * HORA : Math.floor((l.t - DESFASE_CR) / DIA) * DIA + DESFASE_CR;
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push(l.temp);
  }
  const filas = [], altas = [];
  for (const [inicio, temps] of grupos) {
    const min = Math.min(...temps), max = Math.max(...temps);
    const prom = temps.reduce((s, x) => s + x, 0) / temps.length;
    const fuera = temps.filter((x) => x > equipo.umbral_alarma).length;
    filas.push([
      formatFechaCorta(inicio),
      porHora ? pdf(formatHora(inicio)) + " - " + pdf(formatHora(inicio + bloque)) : "Todo el día",
      temp(min), temp(max), temp(prom), String(temps.length), fuera ? String(fuera) : "-"
    ]);
    altas.push(max > equipo.umbral_alarma);
  }
  return {
    titulo: porHora ? "Resumen por hora" : "Resumen por día",
    cabeza: ["Fecha", porHora ? "Hora" : "Período", "Mínima", "Máxima", "Promedio", "Lecturas", "Sobre alarma"],
    filas,
    alta: (fila, i) => altas[i]
  };
}

/* ---------- El PDF (A4 horizontal) ---------- */
async function generarPDF({ datos, equipo, comercio, desde, hasta, conTabla, intervaloMin = 0 }, estado) {
  estado("Descargando las lecturas del período…");
  const [lecturas, todas] = await Promise.all([
    datos.getLecturas(equipo.id, desde, hasta),
    datos.listAlarmas({ equipoId: equipo.id })
  ]);
  if (!lecturas.length) throw new Error("No hay lecturas en ese período. Elija otras fechas.");
  const alarmas = todas
    .filter((a) => a.inicio <= hasta && (a.fin ?? Date.now()) >= desde)
    .sort((a, b) => a.inicio - b.inicio);

  estado("Armando el PDF…");
  await cargarScript(LIB_PDF);
  await cargarScript(LIB_TABLAS);
  const { jsPDF } = window.jspdf;
  const [logo, whatsapp] = await Promise.all([
    imagenReducida("assets/img/logo-rz.png", 240).catch(() => null),
    iconoWhatsApp().catch(() => null)
  ]);
  const s = estadisticas(lecturas, equipo);
  const generado = Date.now();
  // Períodos con el monitoreo apagado dentro del reporte (justifican el faltante)
  const pausas = (equipo.pausas || []).filter((p) => p.inicio < hasta && (p.fin === null || p.fin > desde));

  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const ancho = doc.internal.pageSize.getWidth(), alto = doc.internal.pageSize.getHeight(), M = 14;
  const util = ancho - 2 * M;
  const finPagina = alto - 16; // deja lugar para el pie
  let y = 10;

  // Encabezado
  if (logo) doc.addImage(logo, "JPEG", M, y, 22, 16);
  doc.setFont("helvetica", "bold").setFontSize(15).setTextColor(...AZUL).text(NEGOCIO.nombre, M + 26, y + 6);
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...GRIS);
  // Número con el ícono de WhatsApp a la izquierda
  if (whatsapp) doc.addImage(whatsapp, "PNG", M + 26, y + 8.6, 3.6, 3.6, "whatsapp", "FAST");
  doc.text(NEGOCIO.telefono, M + 26 + (whatsapp ? 4.8 : 0), y + 11.5);
  doc.text(NEGOCIO.correo, M + 26, y + 15.5);
  doc.text("Reporte generado:", ancho - M, y + 6, { align: "right" });
  doc.setTextColor(...AZUL).text(fechaHora(generado), ancho - M, y + 11, { align: "right" });
  y += 20;
  doc.setDrawColor(...AZUL).setLineWidth(0.6).line(M, y, ancho - M, y);

  // Título y datos en dos columnas
  y += 8;
  doc.setFont("helvetica", "bold").setFontSize(15).setTextColor(...AZUL).text(pdf("Historial de temperatura: " + equipo.nombre), M, y);
  doc.autoTable({
    startY: y + 2, margin: { left: M, right: M }, theme: "plain",
    styles: { fontSize: 9, cellPadding: 0.9, textColor: [38, 48, 67] },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 30, textColor: AZUL }, 2: { fontStyle: "bold", cellWidth: 34, textColor: AZUL } },
    body: [
      ["Cliente", pdf(comercio.nombre), "Período", "Desde " + fechaHora(desde) + "  hasta " + fechaHora(hasta)],
      ["Equipo", pdf(equipo.nombre) + (equipo.device_id ? "  (sensor " + equipo.device_id + ")" : ""), "Duración", pdf(formatDuracion(hasta - desde))],
      ["Temp. ideal", temp(equipo.meta) + " o más frío", "Alarma", "Si sube de " + temp(equipo.umbral_alarma) + " por " + equipo.min_persistencia + " min, o sin datos por " + equipo.min_sin_datos + " min"]
    ]
  });
  y = doc.lastAutoTable.finalY + 3;

  // Resumen en recuadros
  const cajas = [
    ["Mínima", temp(s.min)], ["Máxima", temp(s.max)], ["Promedio", temp(s.prom)],
    ["Tiempo en rango", pdf(s.pctEnRango === null ? "-" : s.pctEnRango.toFixed(1).replace(".", ",") + " %")],
    ["Lecturas", String(s.n)], ["Alarmas", String(alarmas.length)]
  ];
  const anchoCaja = (util - (cajas.length - 1) * 3) / cajas.length;
  cajas.forEach(([t, v], i) => {
    const x = M + i * (anchoCaja + 3);
    doc.setFillColor(244, 246, 250).setDrawColor(221, 226, 234).roundedRect(x, y, anchoCaja, 14, 2, 2, "FD");
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...GRIS).text(t, x + 3, y + 5);
    const rojo = (t === "Máxima" && s.max > equipo.umbral_alarma) || (t === "Alarmas" && alarmas.length > 0);
    doc.setFont("helvetica", "bold").setFontSize(12).setTextColor(...(rojo ? ROJO : AZUL)).text(v, x + 3, y + 11.5);
  });
  y += 20;

  // Gráfica: ocupa todo el espacio que queda en la primera página
  doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(...AZUL).text("Gráfica del período", M, y);
  const altoGrafica = Math.max(60, finPagina - (y + 2) - 7);
  estado("Dibujando la gráfica…");
  // Con intervalo elegido, la gráfica dibuja una lectura por intervalo; el resumen y las
  // alarmas siempre usan todas las lecturas, para no perder ninguna falla.
  const enGrafica = intervaloMin > 0 ? muestrear(lecturas, intervaloMin, desde, hasta) : lecturas;
  // La gráfica corta la línea si entre dos puntos pasa más que "min_sin_datos" (un hueco real).
  // Con un intervalo elegido, los puntos están a esa distancia a propósito: no son huecos.
  const equipoGrafica = intervaloMin > 0 ? { ...equipo, min_sin_datos: Math.max(equipo.min_sin_datos, intervaloMin * 2) } : equipo;
  const grafica = await graficaComoImagen(enGrafica, equipoGrafica, desde, hasta, altoGrafica / util, pausas);
  doc.addImage(grafica, "PNG", M, y + 2, util, altoGrafica, "grafica", "FAST"); // FAST = comprimida
  y += altoGrafica + 6;
  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...GRIS)
    .text(pdf("Línea continua: temperatura" + (intervaloMin > 0 ? " (una lectura cada " + (intervaloMin === 60 ? "hora" : intervaloMin + " min") + ")" : "") +
      " · línea punteada: ideal (" + formatTemp(equipo.meta) + ") · línea dorada: alarma (" + formatTemp(equipo.umbral_alarma) + ")" +
      (pausas.length ? " · franja gris: monitoreo apagado" : "")), M, y);

  // Página 2 en adelante: alarmas, lecturas (opcional) y revisión
  doc.addPage();
  y = 16;
  if (pausas.length) {
    doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(...AZUL).text("Períodos con el monitoreo apagado", M, y);
    doc.autoTable({
      startY: y + 2, margin: { left: M, right: M, bottom: 16 }, theme: "grid",
      headStyles: { fillColor: [91, 100, 117], fontSize: 8.5 }, styles: { fontSize: 8.5, cellPadding: 1.5 },
      head: [["Desde", "Hasta", "Duración", "Motivo"]],
      body: pausas.map((p) => [
        fechaHora(p.inicio), p.fin ? fechaHora(p.fin) : "Sigue apagado",
        pdf(formatDuracion((p.fin ?? Date.now()) - p.inicio)), pdf(p.motivo)
      ]),
      columnStyles: { 3: { cellWidth: "auto" } }
    });
    y = doc.lastAutoTable.finalY + 3;
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...GRIS)
      .text("En estos períodos no se guardan lecturas ni se generan alarmas: el faltante de datos está justificado.", M, y + 2);
    y += 10;
  }
  doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(...AZUL).text("Alarmas del período", M, y);
  if (!alarmas.length) {
    doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(38, 48, 67).text("Sin alarmas en el período.", M, y + 6);
    y += 14;
  } else {
    doc.autoTable({
      startY: y + 2, margin: { left: M, right: M, bottom: 16 }, theme: "grid",
      headStyles: { fillColor: AZUL, fontSize: 8.5 }, styles: { fontSize: 8.5, cellPadding: 1.5 },
      head: [["Tipo", "Inicio", "Fin", "Duración", "Máxima", "Estado"]],
      body: alarmas.map((a) => [
        a.tipo === "sin_datos" ? "Sin datos" : "Temperatura alta",
        fechaHora(a.inicio), a.fin ? fechaHora(a.fin) : "En curso",
        pdf(formatDuracion((a.fin ?? Date.now()) - a.inicio)),
        a.valorMax === null ? "-" : temp(a.valorMax),
        a.estado === "resuelta" ? "Resuelta" : a.estado === "reconocida" ? "Revisada" : "Activa"
      ])
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  if (conTabla) {
    const t = intervaloMin > 0 ? filasMuestreo(lecturas, equipo, intervaloMin, desde, hasta) : filasTabla(lecturas, equipo);
    if (y > finPagina - 30) { doc.addPage(); y = 16; }
    doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(...AZUL).text(t.titulo, M, y);
    doc.autoTable({
      startY: y + 2, margin: { left: M, right: M, bottom: 16 }, theme: "striped",
      headStyles: { fillColor: AZUL, fontSize: 8.5 }, styles: { fontSize: 8.5, cellPadding: 1.2 },
      alternateRowStyles: { fillColor: [244, 246, 250] },
      head: [t.cabeza], body: t.filas,
      didParseCell: (c) => { if (c.section === "body" && t.alta(c.row.raw, c.row.index)) c.cell.styles.textColor = ROJO; }
    });
    y = doc.lastAutoTable.finalY + 10;
  }

  // Pie en todas las páginas
  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(...GRIS);
    doc.text(pdf("Refrigeración RZ · Monitoreo de temperatura · " + equipo.nombre + " · UTC-6"), M, alto - 8);
    doc.text("Página " + i + " de " + paginas, ancho - M, alto - 8, { align: "right" });
  }

  const p0 = partesCR(desde), p1 = partesCR(hasta);
  const f = (p) => p.anio + "-" + String(p.mes).padStart(2, "0") + "-" + String(p.dia).padStart(2, "0");
  const limpio = equipo.nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const nombre = "Historial_" + limpio + "_" + f(p0) + (f(p0) === f(p1) ? "" : "_a_" + f(p1)) + ".pdf";
  doc.save(nombre);
  return nombre;
}
