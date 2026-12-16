/* Agenda RZ: visitas y actividades del día a día.
   Todo se guarda SOLO en este teléfono (localStorage). No se envía a ningún servidor.
   El respaldo es un archivo de texto que se comparte a Google Drive. */
"use strict";

const CLAVE = "agenda-rz";
const SERVICIOS = ["Diagnóstico", "Reparación", "Mantenimiento preventivo", "Instalación",
  "Revisita por garantía", "Cotización"];
const OTRAS = ["Llamada", "Cobro", "Compra", "Pendiente"];
const EQUIPOS = ["", "Refrigeradora", "Congelador horizontal", "Congelador vertical", "Exhibidor/vitrina",
  "Cámara fría", "Enfriador de bebidas", "Máquina de hielo", "Lavadora", "Secadora", "Cocina", "Otro"];
const SINTOMAS = ["", "No enfría", "No congela", "No enciende", "Ruido anormal", "Fuga de agua",
  "Exceso de escarcha", "Bota el breaker", "Después de un apagón", "Otro"];

const $ = (s) => document.querySelector(s);
const form = $("#formulario");
const dialogo = $("#dialogo");

let datos = cargar();
let vista = "hoy";
let editando = null;     // id de la actividad abierta en el formulario
let busqueda = "";
let modo = "semana";     // calendario: "semana" o "mes"
let dia = null;          // día escogido en el calendario (null = hoy)

// Horario de la agenda: de 6 a. m. a 10 p. m.
const HORA_INICIO = 6;
const HORA_FIN = 22;

/* ---------- Datos ---------- */
function vacio() { return { actividades: [], clientes: [], ultimoRespaldo: null }; }

function cargar() {
  try {
    const d = JSON.parse(localStorage.getItem(CLAVE));
    return d && Array.isArray(d.actividades) ? { ...vacio(), ...d } : vacio();
  } catch { return vacio(); }
}

function guardar() {
  try { localStorage.setItem(CLAVE, JSON.stringify(datos)); }
  catch { alert("No se pudo guardar. Revisa el espacio del teléfono."); }
}

const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- Fechas ---------- */
function iso(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const hoy = () => iso(new Date());
function sumarDias(fecha, n) {
  const d = new Date(fecha + "T12:00:00");
  d.setDate(d.getDate() + n);
  return iso(d);
}
function fechaBonita(fecha) {
  const t = new Date(fecha + "T12:00:00")
    .toLocaleDateString("es-CR", { weekday: "long", day: "numeric", month: "long" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function horaBonita(hora) {
  if (!hora) return "";
  const [h, m] = hora.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`;
}

/* ---------- Dibujo ---------- */
const esc = (t) => String(t ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const orden = (a, b) =>
  (a.fecha || "9999").localeCompare(b.fecha || "9999") || (a.hora || "99").localeCompare(b.hora || "99");

function enlaces(a) {
  const partes = [];
  const num = (a.telefono || "").replace(/\D/g, "");
  if (num) {
    partes.push(`<a href="tel:${num}">Llamar</a>`);
    partes.push(`<a href="https://wa.me/${num.length === 8 ? "506" + num : num}" target="_blank" rel="noopener">WhatsApp</a>`);
  }
  // Solo se aceptan enlaces web como ubicación
  const mapa = /^https?:\/\//i.test(a.mapa || "") ? a.mapa : "";
  if (mapa || a.lugar) {
    const q = encodeURIComponent(a.lugar || "");
    partes.push(`<a href="${esc(mapa || "https://www.google.com/maps/search/?api=1&query=" + q)}" target="_blank" rel="noopener">Mapa</a>`);
    if (!mapa) partes.push(`<a href="https://waze.com/ul?q=${q}" target="_blank" rel="noopener">Waze</a>`);
  }
  return partes.join("");
}

function enlaceCalendario(a) {
  const dia = a.fecha.replaceAll("-", "");
  let fechas = `${dia}/${sumarDias(a.fecha, 1).replaceAll("-", "")}`;       // todo el día
  if (a.hora) {
    const fin = new Date(`${a.fecha}T${a.hora}:00`);
    fin.setHours(fin.getHours() + 1);
    const hhmm = (h, m) => String(h).padStart(2, "0") + String(m).padStart(2, "0") + "00";
    const [h, m] = a.hora.split(":");
    fechas = `${dia}T${hhmm(+h, +m)}/${iso(fin).replaceAll("-", "")}T${hhmm(fin.getHours(), fin.getMinutes())}`;
  }
  const p = new URLSearchParams({
    action: "TEMPLATE", text: `${a.tipo}: ${a.cliente || a.titulo || ""}`, dates: fechas,
    details: [a.telefono, a.equipo, a.sintoma, a.notas].filter(Boolean).join("\n"), location: a.lugar || ""
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}

function tarjeta(a, conFecha) {
  const detalle = [a.equipo, a.sintoma].filter(Boolean).join(" · ");
  const cuando = [conFecha && a.fecha ? fechaBonita(a.fecha) : "", horaBonita(a.hora)].filter(Boolean).join(" · ");
  const pendiente = a.estado === "pendiente";
  return `<article class="${a.estado}" data-id="${a.id}">
    <button type="button" class="cuerpo" data-accion="editar">
      <span class="tipo">${esc(a.tipo)}${pendiente ? "" : " · " + esc(a.estado)}</span>
      ${cuando ? `<span class="cuando">${esc(cuando)}</span>` : ""}
      <strong>${esc(a.cliente || a.titulo || a.tipo)}</strong>
      ${a.cliente && a.titulo ? `<span>${esc(a.titulo)}</span>` : ""}
      ${detalle ? `<span>${esc(detalle)}</span>` : ""}
      ${a.lugar ? `<span>${esc(a.lugar)}</span>` : ""}
      ${a.notas ? `<span class="notas">${esc(a.notas)}</span>` : ""}
    </button>
    <div class="acciones">
      ${enlaces(a)}
      ${pendiente && a.fecha ? `<a href="${esc(enlaceCalendario(a))}" target="_blank" rel="noopener">Recordatorio</a>` : ""}
      ${pendiente
        ? `<button type="button" data-accion="manana">Pasar a mañana</button>
           <button type="button" data-accion="cancelar">Cancelar</button>
           <button type="button" class="hecha-btn" data-accion="hecha">✓ Hecha</button>`
        : `<button type="button" data-accion="reabrir">Volver a pendiente</button>`}
    </div>
  </article>`;
}

function seccion(titulo, lista, conFecha, siVacia) {
  if (!lista.length && !siVacia) return "";
  return `<h2>${esc(titulo)}</h2>` +
    (lista.length ? lista.map((a) => tarjeta(a, conFecha)).join("") : `<p class="nota">${esc(siVacia)}</p>`);
}

function vistaHoy() {
  const h = hoy();
  const todas = [...datos.actividades].sort(orden);
  const pend = todas.filter((a) => a.estado === "pendiente");
  return seccion("Atrasadas", pend.filter((a) => a.fecha && a.fecha < h), true) +
    seccion("Hoy", pend.filter((a) => a.fecha === h), false, "No hay nada pendiente para hoy.") +
    seccion("Mañana", pend.filter((a) => a.fecha === sumarDias(h, 1)), false) +
    seccion("Sin fecha", pend.filter((a) => !a.fecha), false) +
    seccion("Terminadas hoy", todas.filter((a) => a.estado !== "pendiente" && a.cerrada === h), false);
}

const delDia = (fecha) =>
  datos.actividades.filter((a) => a.fecha === fecha && a.estado !== "cancelada").sort(orden);

// La semana empieza en lunes
const lunes = (fecha) => sumarDias(fecha, -((new Date(fecha + "T12:00:00").getDay() + 6) % 7));
const corta = (fecha, opciones) => new Date(fecha + "T12:00:00").toLocaleDateString("es-CR", opciones);

function ficha(a) {
  return `<button type="button" class="ficha ${a.estado}" data-id="${a.id}" data-accion="editar">${esc(a.cliente || a.titulo || a.tipo)}</button>`;
}

function semana(elegido) {
  const dias = [0, 1, 2, 3, 4, 5, 6].map((i) => sumarDias(lunes(elegido), i));
  // Una hora fuera del horario se muestra en la primera o la última fila
  const fila = (a) => Math.min(HORA_FIN, Math.max(HORA_INICIO, Number(a.hora.slice(0, 2))));
  let html = `<div class="semana"><span></span>` + dias.map((d) =>
    `<button type="button" class="dia ${d === hoy() ? "es-hoy" : ""}" data-dia="${d}">${esc(corta(d, { weekday: "short" }))}<b>${+d.slice(8)}</b></button>`).join("");
  html += `<span class="hora">Sin hora</span>` + dias.map((d) =>
    `<div class="celda" data-fecha="${d}" data-hora="">${delDia(d).filter((a) => !a.hora).map(ficha).join("")}</div>`).join("");
  for (let h = HORA_INICIO; h <= HORA_FIN; h++) {
    const hora = String(h).padStart(2, "0") + ":00";
    html += `<span class="hora">${h % 12 || 12} ${h < 12 ? "am" : "pm"}</span>` + dias.map((d) =>
      `<div class="celda" data-fecha="${d}" data-hora="${hora}">${delDia(d).filter((a) => a.hora && fila(a) === h).map(ficha).join("")}</div>`).join("");
  }
  return html + "</div>";
}

function mes(elegido) {
  const primero = elegido.slice(0, 8) + "01";
  let html = `<div class="mes">` + ["L", "K", "M", "J", "V", "S", "D"].map((l) => `<span>${l}</span>`).join("");
  let d = lunes(primero);
  // Semanas completas hasta cubrir todo el mes
  do {
    for (let i = 0; i < 7; i++, d = sumarDias(d, 1)) {
      const n = delDia(d).length;
      const clases = [d.slice(0, 7) !== elegido.slice(0, 7) ? "otro" : "", d === hoy() ? "es-hoy" : "", d === elegido ? "elegido" : ""].join(" ");
      html += `<button type="button" class="${clases}" data-dia="${d}">${+d.slice(8)}${n ? `<i>${n}</i>` : ""}</button>`;
    }
  } while (d.slice(0, 7) <= elegido.slice(0, 7));
  return html + "</div>" + seccion(fechaBonita(elegido), delDia(elegido), false, "Libre");
}

function vistaCalendario() {
  const elegido = dia || hoy();
  const titulo = modo === "mes"
    ? corta(elegido, { month: "long", year: "numeric" })
    : `${corta(lunes(elegido), { day: "numeric", month: "short" })} – ${corta(sumarDias(lunes(elegido), 6), { day: "numeric", month: "short" })}`;
  return `<div class="cambio">
      <button type="button" data-modo="semana" class="${modo === "semana" ? "activa" : ""}">Semana</button>
      <button type="button" data-modo="mes" class="${modo === "mes" ? "activa" : ""}">Mes</button>
    </div>
    <div class="paso">
      <button type="button" data-paso="-1" aria-label="Anterior">‹</button>
      <button type="button" data-paso="0">${esc(titulo)}</button>
      <button type="button" data-paso="1" aria-label="Siguiente">›</button>
    </div>` + (modo === "mes" ? mes(elegido) : semana(elegido));
}

// Avanza o retrocede una semana o un mes; 0 vuelve a hoy
function mover(paso) {
  if (!paso) { dia = null; return; }
  const elegido = dia || hoy();
  if (modo === "semana") { dia = sumarDias(elegido, 7 * paso); return; }
  const d = new Date(elegido.slice(0, 8) + "01T12:00:00");
  d.setMonth(d.getMonth() + paso);
  dia = iso(d);
}

function listaClientes() {
  const q = busqueda.toLowerCase();
  const lista = datos.clientes
    .filter((c) => `${c.nombre} ${c.telefono}`.toLowerCase().includes(q))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  if (!lista.length) return `<p class="nota">Los clientes se guardan solos al anotar una visita.</p>`;
  return lista.map((c) => {
    const historial = datos.actividades.filter((a) => a.cliente === c.nombre).sort(orden).reverse();
    return `<details data-nombre="${esc(c.nombre)}">
      <summary><strong>${esc(c.nombre)}</strong> <span>${esc(c.telefono)}</span></summary>
      <div class="acciones">${enlaces(c)}<button type="button" data-accion="visita-cliente">Nueva visita</button></div>
      ${historial.map((a) => `<p>${a.fecha ? esc(fechaBonita(a.fecha)) : "Sin fecha"} · ${esc(a.tipo)} · ${esc(a.estado)}</p>`).join("")}
    </details>`;
  }).join("");
}

function vistaClientes() {
  return `<input id="buscar" type="search" placeholder="Buscar por nombre o teléfono" value="${esc(busqueda)}">
    <div id="clientes">${listaClientes()}</div>`;
}

function vistaRespaldo() {
  const u = datos.ultimoRespaldo;
  return `<h2>Respaldo</h2>
    <p>Último respaldo: <strong>${u ? esc(fechaBonita(u)) : "nunca"}</strong></p>
    <p>Tienes ${datos.actividades.length} actividades y ${datos.clientes.length} clientes en este teléfono.</p>
    <button type="button" class="principal ancho" data-accion="respaldar">Guardar en Drive</button>
    <p class="nota">Se abre la lista para compartir: elige <strong>Drive</strong> y guarda.</p>
    <button type="button" class="ancho" data-accion="restaurar">Restaurar desde un respaldo</button>
    <p class="nota">Reemplaza lo que hay en el teléfono por lo que tiene el archivo.</p>`;
}

function dibujar() {
  const vistas = { hoy: vistaHoy, calendario: vistaCalendario, clientes: vistaClientes, respaldo: vistaRespaldo };
  $("#vista").innerHTML = vistas[vista]();
  $("#fecha-hoy").textContent = fechaBonita(hoy());
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("activa", b.dataset.vista === vista));
  const falta = datos.actividades.length > 0 && datos.ultimoRespaldo !== hoy();
  $("#aviso-respaldo").hidden = !falta || vista === "respaldo";
  $("#texto-respaldo").textContent = "Falta el respaldo de hoy.";
}

/* ---------- Formulario ---------- */
function opciones(lista, textoVacio) {
  return lista.map((v) => `<option value="${esc(v)}">${esc(v || textoVacio)}</option>`).join("");
}

function ajustarCampos() {
  const tipo = form.tipo.value;
  const esServicio = SERVICIOS.includes(tipo);
  $("#campos-cliente").hidden = tipo === "Compra" || tipo === "Pendiente";
  $("#campos-equipo").hidden = !esServicio;
  $("#campo-titulo").hidden = esServicio;
}

function abrirFormulario(actividad, inicial = {}) {
  editando = actividad ? actividad.id : null;
  form.reset();
  const a = actividad || { tipo: SERVICIOS[0], fecha: hoy(), ...inicial };
  for (const campo of ["tipo", "cliente", "telefono", "lugar", "mapa", "equipo", "sintoma", "titulo", "fecha", "hora", "notas"]) {
    form[campo].value = a[campo] || "";
  }
  $("#lista-clientes").innerHTML = datos.clientes.map((c) => `<option value="${esc(c.nombre)}">`).join("");
  $("#titulo-form").textContent = actividad ? "Editar" : "Nueva actividad";
  $("#borrar").hidden = !actividad;
  ajustarCampos();
  dialogo.showModal();
}

form.tipo.innerHTML = `<optgroup label="Visitas">${opciones(SERVICIOS)}</optgroup>
  <optgroup label="Otras actividades">${opciones(OTRAS)}</optgroup>`;
form.equipo.innerHTML = opciones(EQUIPOS, "(sin indicar)");
form.sintoma.innerHTML = opciones(SINTOMAS, "(sin indicar)");
const HORAS = [""];
for (let m = HORA_INICIO * 60; m <= HORA_FIN * 60; m += 15) {
  HORAS.push(String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"));
}
form.hora.innerHTML = HORAS.map((h) => `<option value="${h}">${h ? horaBonita(h) : "(sin hora)"}</option>`).join("");
form.tipo.addEventListener("change", ajustarCampos);

// Al escoger un cliente conocido se rellenan sus datos
form.cliente.addEventListener("input", () => {
  const c = datos.clientes.find((x) => x.nombre === form.cliente.value);
  if (!c) return;
  for (const campo of ["telefono", "lugar", "mapa"]) form[campo].value = c[campo] || "";
});

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const a = {};
  for (const [campo, valor] of new FormData(form)) a[campo] = valor.trim();
  // Los campos ocultos para ese tipo no se guardan
  if ($("#campos-cliente").hidden) a.cliente = a.telefono = a.lugar = a.mapa = "";
  if ($("#campos-equipo").hidden) a.equipo = a.sintoma = "";
  if ($("#campo-titulo").hidden) a.titulo = "";
  if (!a.cliente && !a.titulo) { alert("Escribe el cliente o qué hay que hacer."); return; }

  if (a.cliente) {
    let c = datos.clientes.find((x) => x.nombre.toLowerCase() === a.cliente.toLowerCase());
    if (!c) datos.clientes.push(c = { nombre: a.cliente, telefono: "", lugar: "", mapa: "" });
    a.cliente = c.nombre;
    for (const campo of ["telefono", "lugar", "mapa"]) if (a[campo]) c[campo] = a[campo];
  }

  const previa = datos.actividades.find((x) => x.id === editando);
  if (previa) Object.assign(previa, a);
  else datos.actividades.push({ id: nuevoId(), estado: "pendiente", cerrada: null, ...a });
  guardar();
  dialogo.close();
  dibujar();
});

/* ---------- Respaldo ---------- */
async function respaldar() {
  const contenido = JSON.stringify({ app: "agenda-rz", version: 1, ...datos, ultimoRespaldo: hoy() }, null, 1);
  // Android solo deja compartir ciertos tipos de archivo: por eso va como .txt
  const archivo = new File([contenido], `agenda_rz_${hoy()}.txt`, { type: "text/plain" });
  if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo] }); }
    catch { return; }                       // se canceló: no cuenta como respaldo
  } else {
    const enlace = document.createElement("a");
    enlace.href = URL.createObjectURL(archivo);
    enlace.download = archivo.name;
    enlace.click();
    setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
  }
  datos.ultimoRespaldo = hoy();
  guardar();
  dibujar();
}

$("#archivo").addEventListener("change", async (e) => {
  const archivo = e.target.files[0];
  e.target.value = "";
  if (!archivo) return;
  let d;
  try { d = JSON.parse(await archivo.text()); } catch { d = null; }
  if (!d || d.app !== "agenda-rz" || !Array.isArray(d.actividades) || !Array.isArray(d.clientes)) {
    alert("Ese archivo no es un respaldo de la agenda.");
    return;
  }
  if (!confirm(`El respaldo tiene ${d.actividades.length} actividades y ${d.clientes.length} clientes. ¿Reemplazar lo que hay en el teléfono?`)) return;
  localStorage.setItem(CLAVE + "-antes", JSON.stringify(datos));   // por si hubo un error
  datos = { actividades: d.actividades.map((a) => ({ ...a, id: /^[a-z0-9]+$/.test(a.id) ? a.id : nuevoId(),
      estado: ["pendiente", "hecha", "cancelada"].includes(a.estado) ? a.estado : "pendiente" })),
    clientes: d.clientes, ultimoRespaldo: d.ultimoRespaldo || null };
  guardar();
  dibujar();
});

/* ---------- Botones ---------- */
document.addEventListener("click", (e) => {
  const boton = e.target.closest("button");
  if (!boton) {
    // Tocar un espacio libre de la semana crea una actividad en ese día y hora
    const celda = e.target.closest(".celda");
    if (celda) abrirFormulario(null, { fecha: celda.dataset.fecha, hora: celda.dataset.hora });
    return;
  }
  if (boton.dataset.modo) { modo = boton.dataset.modo; dibujar(); return; }
  if (boton.dataset.paso) { mover(Number(boton.dataset.paso)); dibujar(); return; }
  if (boton.dataset.dia) {
    // En la semana, tocar el encabezado de un día lo abre en el mes
    dia = boton.dataset.dia; modo = "mes"; dibujar(); return;
  }
  if (boton.dataset.vista) { vista = boton.dataset.vista; dibujar(); window.scrollTo(0, 0); return; }

  const id = boton.dataset.id || boton.closest("article")?.dataset.id;
  const a = datos.actividades.find((x) => x.id === id);
  const cambiar = (cambios) => { Object.assign(a, cambios); guardar(); dibujar(); };

  switch (boton.dataset.accion) {
    case "nueva": abrirFormulario(null, vista === "calendario" && dia ? { fecha: dia } : {}); break;
    case "editar": abrirFormulario(a); break;
    case "cerrar": dialogo.close(); break;
    case "hecha": cambiar({ estado: "hecha", cerrada: hoy() }); break;
    case "cancelar": if (confirm("¿Cancelar esta actividad?")) cambiar({ estado: "cancelada", cerrada: hoy() }); break;
    case "reabrir": cambiar({ estado: "pendiente", cerrada: null }); break;
    case "manana": cambiar({ fecha: sumarDias(hoy(), 1) }); break;
    case "borrar":
      if (!confirm("¿Borrar para siempre?")) break;
      datos.actividades = datos.actividades.filter((x) => x.id !== editando);
      guardar(); dialogo.close(); dibujar(); break;
    case "visita-cliente": {
      const nombre = boton.closest("details").dataset.nombre;
      const c = datos.clientes.find((x) => x.nombre === nombre);
      abrirFormulario(null, { cliente: c.nombre, telefono: c.telefono, lugar: c.lugar, mapa: c.mapa });
      break;
    }
    case "respaldar": respaldar(); break;
    case "restaurar": $("#archivo").click(); break;
  }
});

document.addEventListener("input", (e) => {
  if (e.target.id !== "buscar") return;
  busqueda = e.target.value;
  $("#clientes").innerHTML = listaClientes();
});

// Al volver a la app otro día, se actualiza "Hoy"
document.addEventListener("visibilitychange", () => { if (!document.hidden && !dialogo.open) dibujar(); });

/* ---------- Instalación y arranque ---------- */
if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("sw.js").catch((e) => console.warn("Service worker:", e));
}
// Pide al teléfono que no borre los datos para liberar espacio
navigator.storage?.persist?.();
dibujar();
