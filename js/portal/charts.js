/* =========================================================
   Refrigeración RZ — Gráficas de temperatura
   - minigrafica(): SVG liviano para las tarjetas del panel.
   - graficoTemperatura(): Chart.js (cargado por CDN como window.Chart)
     con banda del rango permitido, meta y umbral.
   ========================================================= */

import {
  formatHora, formatFecha, formatFechaHora, formatTemp, formatNumero, inicioDiaCR
} from "./format.js";

const MIN = 60 * 1000;
const HORA = 60 * MIN;
const POR_HORAS = new Set(["1h", "4h", "12h", "24h"]); // eje X con horas; el resto, con fechas
const DIA = 24 * HORA;

const COLOR = {
  linea: "#1b2a4a",
  banda: "rgba(27, 42, 74, 0.07)",
  meta: "#2a3d63",
  umbral: "#8a5d00",   // ámbar oscuro: límite de alarma (el rojo se reserva para alarmas activas)
  rejilla: "#eceff4",
  texto: "#535d6e"
};

/** Divide la serie donde hay huecos mayores al tiempo de "sin datos". */
function tramos(lecturas, maxHuecoMs) {
  const salida = [];
  let actual = [];
  lecturas.forEach((l, i) => {
    if (i > 0 && l.t - lecturas[i - 1].t > maxHuecoMs) {
      salida.push(actual);
      actual = [];
    }
    actual.push(l);
  });
  if (actual.length) salida.push(actual);
  return salida;
}

/** Reduce puntos conservando picos: por cada bloque guarda la mínima y la máxima. */
export function reducir(lecturas, maxPuntos) {
  if (lecturas.length <= maxPuntos) return lecturas;
  const bloque = Math.ceil(lecturas.length / (maxPuntos / 2));
  const salida = [];
  for (let i = 0; i < lecturas.length; i += bloque) {
    const grupo = lecturas.slice(i, i + bloque);
    let min = grupo[0], max = grupo[0];
    for (const l of grupo) {
      if (l.temp < min.temp) min = l;
      if (l.temp > max.temp) max = l;
    }
    if (min === max) salida.push(min);
    else salida.push(min.t < max.t ? min : max, min.t < max.t ? max : min);
  }
  return salida;
}

function limitesY(lecturas, equipo) {
  let min = equipo.meta, max = equipo.umbral_alarma;
  for (const l of lecturas) {
    if (l.temp < min) min = l.temp;
    if (l.temp > max) max = l.temp;
  }
  const margen = Math.max(1, (max - min) * 0.1);
  // Grados enteros en los extremos del eje
  return { min: Math.floor(min - margen), max: Math.ceil(max + margen) };
}

/* =========================================================
   Minigráfica SVG (últimas 24 h)
   ========================================================= */
export function minigrafica(lecturas, equipo, desde, hasta) {
  const W = 300, H = 64, P = 4;
  const { min, max } = limitesY(lecturas, equipo);
  const x = (t) => P + ((t - desde) / (hasta - desde)) * (W - 2 * P);
  const y = (v) => P + (1 - (v - min) / (max - min)) * (H - 2 * P);
  const r = (n) => n.toFixed(1);

  const lineas = tramos(lecturas, equipo.min_sin_datos * MIN)
    .map((tramo) => '<polyline points="' + tramo.map((l) => r(x(l.t)) + "," + r(y(l.temp))).join(" ") + '"/>')
    .join("");

  let resumen = "Sin lecturas en las últimas 24 horas";
  if (lecturas.length) {
    const temps = lecturas.map((l) => l.temp);
    resumen = "Últimas 24 horas: mínima " + formatTemp(Math.min(...temps)) + ", máxima " + formatTemp(Math.max(...temps));
  }

  return (
    '<svg class="minigrafica" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="' + resumen + '">' +
      '<line class="minigrafica__umbral" x1="0" x2="' + W + '" y1="' + r(y(equipo.umbral_alarma)) + '" y2="' + r(y(equipo.umbral_alarma)) + '"/>' +
      '<line class="minigrafica__meta" x1="0" x2="' + W + '" y1="' + r(y(equipo.meta)) + '" y2="' + r(y(equipo.meta)) + '"/>' +
      '<g class="minigrafica__serie">' + lineas + "</g>" +
    "</svg>"
  );
}

/* =========================================================
   Gráfica principal (Chart.js)
   ========================================================= */

// Marcas del eje X alineadas a horas/días de Costa Rica
function marcasX(desde, hasta, rango) {
  const marcas = [];
  if (POR_HORAS.has(rango)) {
    // Marcas cada 10 min (1 h), 30 min (4 h), 2 h (12 h) o 4 h (24 h)
    const paso = { "1h": 10 * MIN, "4h": 30 * MIN, "12h": 2 * HORA, "24h": 4 * HORA }[rango];
    for (let t = inicioDiaCR(desde); t <= hasta; t += paso) if (t >= desde) marcas.push(t);
  } else {
    const salto = rango === "7d" ? 1 : 5;
    for (let t = inicioDiaCR(desde); t <= hasta; t = inicioDiaCR(t + salto * DIA + 2 * HORA)) if (t >= desde) marcas.push(t);
  }
  return marcas;
}

// Banda del rango permitido + líneas de meta y umbral, con etiquetas
const pluginLimites = {
  id: "rzLimites",
  beforeDatasetsDraw(chart, args, opciones) {
    const { ctx, chartArea: area, scales: { y } } = chart;
    const yU = y.getPixelForValue(opciones.umbral);
    const yM = y.getPixelForValue(opciones.meta);
    ctx.save();
    // Rango permitido: todo lo que está por debajo del umbral de alarma
    ctx.fillStyle = COLOR.banda;
    ctx.fillRect(area.left, Math.max(yU, area.top), area.right - area.left, area.bottom - Math.max(yU, area.top));
    linea(ctx, area, yM, COLOR.meta, 1.5, [6, 4]);
    linea(ctx, area, yU, COLOR.umbral, 2, []);
    // Períodos con el monitoreo apagado: franja rayada gris (faltante justificado)
    const x = chart.scales.x;
    for (const p of opciones.pausas || []) {
      const x0 = Math.max(area.left, x.getPixelForValue(p.inicio));
      const x1 = Math.min(area.right, x.getPixelForValue(p.fin ?? x.max));
      if (x1 <= x0) continue;
      ctx.fillStyle = "rgba(91, 100, 117, 0.16)";
      ctx.fillRect(x0, area.top, x1 - x0, area.bottom - area.top);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, area.top, x1 - x0, area.bottom - area.top);
      ctx.clip();
      ctx.strokeStyle = "rgba(91, 100, 117, 0.35)";
      ctx.lineWidth = 1;
      for (let d = x0 - (area.bottom - area.top); d < x1; d += 9) {
        ctx.beginPath(); ctx.moveTo(d, area.bottom); ctx.lineTo(d + (area.bottom - area.top), area.top); ctx.stroke();
      }
      ctx.restore();
      if (x1 - x0 > 70) {
        ctx.fillStyle = "#3b4352";
        ctx.font = "600 11px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("Apagado", (x0 + x1) / 2, area.top + 14);
      }
    }
    ctx.restore();
  },
  // Los valores de meta y alarma van en la leyenda, debajo de la gráfica,
  // para que ningún texto tape las lecturas.
};

function linea(ctx, area, yPix, color, ancho, guiones) {
  if (yPix < area.top || yPix > area.bottom) return;
  ctx.beginPath();
  ctx.setLineDash(guiones);
  ctx.strokeStyle = color;
  ctx.lineWidth = ancho;
  ctx.moveTo(area.left, yPix);
  ctx.lineTo(area.right, yPix);
  ctx.stroke();
}

/**
 * Crea (o reemplaza) la gráfica de temperatura en un <canvas>.
 * @param rango "1h" | "4h" | "12h" | "24h" | "7d" | "30d" (formato del eje X)
 */
export function graficoTemperatura(canvas, { lecturas, equipo, desde, hasta, rango, pausas = [] }) {
  const Chart = window.Chart;
  if (!Chart) throw new Error("Chart.js no cargó. Revisa tu conexión a internet.");

  const anterior = Chart.getChart(canvas);
  if (anterior) anterior.destroy();

  // Puntos con null en los huecos para que la línea se corte (sin datos)
  const datos = [];
  // Se adapta al ancho: en el teléfono, menos puntos (sin perder picos: se
  // conserva la mínima y la máxima de cada grupo) y línea más fina.
  const ancho = canvas.clientWidth || (canvas.parentElement && canvas.parentElement.clientWidth) || 800;
  const angosta = ancho < 600;
  const reducidas = reducir(lecturas, Math.max(80, Math.round(ancho * (angosta ? 0.6 : 1.2))));
  // Puntos solo si quedan bien separados (px por lectura)
  const separacion = ancho / Math.max(1, reducidas.length);
  const radioPunto = separacion >= 16 ? (angosta ? 2.5 : 3) : separacion >= 9 ? 1.5 : 0;
  reducidas.forEach((l, i) => {
    if (i > 0 && l.t - reducidas[i - 1].t > equipo.min_sin_datos * MIN) datos.push({ x: reducidas[i - 1].t + 1, y: null });
    datos.push({ x: l.t, y: l.temp });
  });

  const { min, max } = limitesY(lecturas, equipo);

  return new Chart(canvas, {
    type: "line",
    data: {
      datasets: [{
        label: "Temperatura",
        data: datos,
        borderColor: COLOR.linea,
        borderWidth: angosta ? 1.5 : 2,
        pointRadius: radioPunto,
        pointBackgroundColor: COLOR.linea,
        pointBorderWidth: 0,
        pointHoverRadius: 4,
        pointHitRadius: 10, // fácil de tocar con el dedo aunque no se vea el punto
        pointHoverBackgroundColor: COLOR.linea,
        spanGaps: false,
        tension: 0
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      parsing: false,
      normalized: true,
      interaction: { mode: "nearest", axis: "x", intersect: false },
      scales: {
        x: {
          type: "linear",
          min: desde,
          max: hasta,
          afterBuildTicks: (eje) => { eje.ticks = marcasX(desde, hasta, rango).map((v) => ({ value: v })); },
          ticks: {
            color: COLOR.texto,
            maxRotation: 0,
            autoSkipPadding: angosta ? 14 : 8,
            font: { size: angosta ? 11 : 12 },
            callback: (v) => (POR_HORAS.has(rango) ? formatHora(v) : formatFecha(v))
          },
          grid: { color: COLOR.rejilla }
        },
        y: {
          min,
          max,
          ticks: { color: COLOR.texto, maxTicksLimit: angosta ? 6 : 10, font: { size: angosta ? 11 : 12 }, callback: (v) => formatNumero(v) + " °C" },
          grid: { color: COLOR.rejilla }
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => formatFechaHora(items[0].parsed.x),
            label: (item) => " " + formatTemp(item.parsed.y)
          }
        },
        rzLimites: { umbral: equipo.umbral_alarma, meta: equipo.meta, pausas }
      }
    },
    plugins: [pluginLimites]
  });
}
