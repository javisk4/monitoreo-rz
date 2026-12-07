/* =========================================================
   Refrigeración RZ — configuracion.html
   Configuración de equipos. En la nube es solo para el administrador RZ,
   que entra directo con su sesión (ficha D-009). En el laboratorio local:
   1. Pide la contraseña.
   2. Muestra un formulario por equipo: nombre, temperatura ideal,
      alarma y minutos. Al guardar, Supabase vuelve a verificar la
      contraseña y revisa que los valores tengan sentido.
   La contraseña solo se guarda en memoria mientras la página esté
   abierta: al recargar o salir, hay que escribirla de nuevo.
   ========================================================= */

import { iniciarPortal, revisarAlarmas, aviso, esc } from "../ui.js";
import { formatTemp, formatFechaHora, formatDuracion } from "../format.js";
import { pausaActiva } from "../rules.js";

const ctx = await iniciarPortal();
const { datos, equipos } = ctx;
document.getElementById("main").setAttribute("aria-busy", "false");
datos.listAlarmas().then((a) => revisarAlarmas(ctx, a)).catch(() => {});

const secAcceso = document.querySelector("[data-acceso]");
const secEditor = document.querySelector("[data-editor]");
const contEquipos = document.querySelector("[data-equipos-config]");
let clave = null; // solo en memoria

// En la nube, la configuración es solo del administrador RZ (ficha D-009):
// con su sesión activa entra directo, sin contraseña de configuración.
// Un cliente que llegue aquí por un enlace vuelve al panel.
const enNube = typeof datos.esAdministrador === "function";
if (enNube && !ctx.comercio.admin) {
  location.replace("portal.html");
  await new Promise(() => {}); // la página no sigue
}

if (typeof datos.verificarClaveAdmin !== "function") {
  document.querySelector("[data-solo-nube]").hidden = false;
} else if (enNube) {
  clave = ""; // Supabase revisa que la sesión sea de administrador
  document.querySelector("[data-salir-config]").closest("p").hidden = true;
  queueMicrotask(() => { pintarEditor(); secEditor.hidden = false; });
} else {
  secAcceso.hidden = false; // laboratorio local: sigue con contraseña
}

/* ---------- Paso 1: contraseña ---------- */
const formAcceso = document.getElementById("form-acceso");
const campoClave = document.getElementById("clave-admin");
const estadoAcceso = document.getElementById("acceso-estado");

function estado(el, texto, tipo) {
  el.className = "form-status" + (tipo ? " is-" + tipo : "");
  el.textContent = texto;
}

formAcceso.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!campoClave.value) {
    estado(estadoAcceso, "Escriba la contraseña.", "error");
    campoClave.focus();
    return;
  }
  const boton = formAcceso.querySelector("button");
  boton.disabled = true;
  estado(estadoAcceso, "Verificando…");
  try {
    if (await datos.verificarClaveAdmin(campoClave.value)) {
      clave = campoClave.value;
      campoClave.value = "";
      estado(estadoAcceso, "");
      secAcceso.hidden = true;
      pintarEditor();
      secEditor.hidden = false;
      secEditor.querySelector("input")?.focus();
    } else {
      estado(estadoAcceso, "Contraseña incorrecta. Después de 5 intentos se bloquea 10 minutos.", "error");
      campoClave.select();
    }
  } catch (err) {
    estado(estadoAcceso, err.message, "error");
  } finally {
    boton.disabled = false;
  }
});

document.querySelector("[data-salir-config]").addEventListener("click", () => {
  clave = null;
  secEditor.hidden = true;
  secAcceso.hidden = false;
  campoClave.focus();
});

/* ---------- Paso 2: un formulario por equipo ---------- */
const numero = (v) => String(v).replace(".", ",");
const leerNumero = (v) => Number(String(v).trim().replace(",", ".").replace("−", "-"));

function formularioHTML(eq) {
  const id = esc(eq.id);
  return (
    '<article class="card config-equipo" data-tarjeta="' + id + '">' +
    "<h2>" + esc(eq.nombre) + "</h2>" +
    '<p class="config-equipo__sensor">Sensor ' + esc(eq.device_id || "—") + "</p>" +
    '<div class="config-estado" data-estado-equipo="' + id + '">' + estadoMonitoreoHTML(eq) + "</div>" +
    '<form class="config-equipo__form" data-equipo="' + id + '" novalidate>' +
      campo(id, "nombre", "Nombre del equipo", '<input type="text" maxlength="40" value="' + esc(eq.nombre) + '">',
        "Como lo verá el cliente. Por ejemplo: Congelador de carnes.") +
      campo(id, "meta", "Temperatura ideal (°C)", '<input type="text" inputmode="decimal" value="' + numero(eq.meta) + '">',
        "La temperatura a la que debería estar. Para congeladores suele ser −18.") +
      campo(id, "umbral_alarma", "Alarma si sube de (°C)", '<input type="text" inputmode="decimal" value="' + numero(eq.umbral_alarma) + '">',
        "Si la temperatura pasa de este valor y se mantiene, se activa la alarma. Debe ser más caliente que la ideal.") +
      campo(id, "min_persistencia", "Minutos antes de alarmar", '<input type="number" min="5" max="240" step="1" value="' + eq.min_persistencia + '">',
        "Cuánto tiempo seguido debe estar sobre la alarma. Evita avisos por abrir la puerta un momento. (5 a 240)") +
      campo(id, "min_sin_datos", "Minutos sin datos antes de alarmar", '<input type="number" min="10" max="240" step="1" value="' + eq.min_sin_datos + '">',
        "Si el sensor deja de reportar este tiempo (corte de luz o de internet), se avisa. (10 a 240)") +
      '<div class="config-equipo__pie">' +
        '<button type="submit" class="btn btn--primary">Guardar cambios</button>' +
        '<p class="form-status" role="status" aria-live="polite"></p>' +
      "</div>" +
    "</form>" +
    "</article>"
  );
}

/* ---------- Apagar / encender el monitoreo (mantenimiento o falla) ---------- */
function estadoMonitoreoHTML(eq) {
  const pausa = pausaActiva(eq, Date.now());
  if (pausa) {
    return (
      '<h3 class="config-estado__titulo">Estado del monitoreo</h3>' +
      '<p class="config-estado__apagado"><strong>Apagado</strong> desde ' + esc(formatFechaHora(pausa.inicio)) +
        " (" + esc(formatDuracion(Date.now() - pausa.inicio)) + ").<br>Motivo: " + esc(pausa.motivo) + "</p>" +
      '<button type="button" class="btn btn--primary" data-encender>Volver a encender el monitoreo</button>' +
      '<p class="form-status" role="status" aria-live="polite"></p>'
    );
  }
  return (
    '<h3 class="config-estado__titulo">Estado del monitoreo</h3>' +
    '<p class="config-estado__texto"><strong>Encendido.</strong> Si el equipo entra en mantenimiento o está en falla, apague el monitoreo: no se guardan lecturas ni hay alarmas, y el faltante queda justificado en la bitácora y los reportes.</p>' +
    '<div class="field"><label for="motivo-' + esc(eq.id) + '">Motivo para apagar</label>' +
      '<input id="motivo-' + esc(eq.id) + '" type="text" maxlength="200" placeholder="Ej.: Mantenimiento preventivo" data-motivo></div>' +
    '<button type="button" class="btn btn--outline btn-apagar" data-apagar>Apagar monitoreo</button>' +
    '<p class="form-status" role="status" aria-live="polite"></p>'
  );
}

async function cambiarMonitoreo(e) {
  const boton = e.target.closest("[data-apagar], [data-encender]");
  if (!boton) return;
  const caja = boton.closest("[data-estado-equipo]");
  const eq = ctx.equiposPorId.get(caja.dataset.estadoEquipo);
  const salida = caja.querySelector(".form-status");
  const apagar = boton.hasAttribute("data-apagar");
  const motivo = apagar ? caja.querySelector("[data-motivo]").value.trim() : "";
  if (apagar && motivo.length < 3) {
    estado(salida, "Escriba el motivo (por ejemplo: «Compresor en reparación»).", "error");
    caja.querySelector("[data-motivo]").focus();
    return;
  }
  boton.disabled = true;
  estado(salida, apagar ? "Apagando…" : "Encendiendo…");
  try {
    if (apagar) await datos.pausarEquipo(clave, eq.id, motivo);
    else await datos.reanudarEquipo(clave, eq.id);
    // Leer otra vez los períodos apagados de este equipo
    const actual = (await datos.listEquipos()).find((x) => x.id === eq.id);
    if (actual) eq.pausas = actual.pausas;
    caja.innerHTML = estadoMonitoreoHTML(eq);
    estado(caja.querySelector(".form-status"), apagar
      ? "Monitoreo apagado. No se guardan lecturas hasta que lo vuelva a encender."
      : "Monitoreo encendido otra vez.", "ok");
    aviso(eq.nombre + (apagar ? ": monitoreo apagado (" + motivo + ")." : ": monitoreo encendido."));
  } catch (err) {
    estado(salida, err.message, "error");
    boton.disabled = false;
  }
}

function campo(id, nombre, etiqueta, control, ayuda) {
  const idCampo = "cfg-" + id + "-" + nombre;
  return (
    '<div class="field">' +
      '<label for="' + idCampo + '">' + etiqueta + "</label>" +
      control.replace("<input ", '<input id="' + idCampo + '" name="' + nombre + '" aria-describedby="' + idCampo + '-ayuda" ') +
      '<small class="field__ayuda" id="' + idCampo + '-ayuda">' + ayuda + "</small>" +
    "</div>"
  );
}

function pintarEditor() {
  contEquipos.innerHTML = equipos.map(formularioHTML).join("");
  contEquipos.querySelectorAll("form").forEach((f) => f.addEventListener("submit", guardar));
  contEquipos.querySelectorAll("[data-estado-equipo]").forEach((c) => c.addEventListener("click", cambiarMonitoreo));
}

/** Las mismas reglas que revisa Supabase, para avisar antes de enviar. */
function validar(v) {
  if (v.nombre.length < 2 || v.nombre.length > 40) return "El nombre debe tener entre 2 y 40 caracteres.";
  if (!Number.isFinite(v.meta) || !Number.isFinite(v.umbral_alarma)) return "Escriba las temperaturas como números, por ejemplo −18 o −12,5.";
  if (v.meta < -40 || v.umbral_alarma > 20) return "Las temperaturas deben estar entre −40 °C y 20 °C.";
  if (v.meta >= v.umbral_alarma) return "La temperatura ideal debe ser más fría que la de alarma.";
  if (!(v.min_persistencia >= 5 && v.min_persistencia <= 240)) return "Los minutos antes de alarmar deben estar entre 5 y 240.";
  if (!(v.min_sin_datos >= 10 && v.min_sin_datos <= 240)) return "Los minutos sin datos deben estar entre 10 y 240.";
  return "";
}

async function guardar(e) {
  e.preventDefault();
  const f = e.currentTarget;
  const eq = ctx.equiposPorId.get(f.dataset.equipo);
  const salida = f.querySelector(".form-status");
  const v = {
    id: eq.id,
    nombre: f.elements.nombre.value.trim(),
    meta: leerNumero(f.elements.meta.value),
    umbral_alarma: leerNumero(f.elements.umbral_alarma.value),
    min_persistencia: Math.round(Number(f.elements.min_persistencia.value)),
    min_sin_datos: Math.round(Number(f.elements.min_sin_datos.value))
  };
  const problema = validar(v);
  if (problema) return estado(salida, problema, "error");

  const boton = f.querySelector("button");
  boton.disabled = true;
  estado(salida, "Guardando…");
  try {
    await datos.guardarEquipo(clave, v);
    Object.assign(eq, { ...v, meta: Math.round(v.meta * 10) / 10, umbral_alarma: Math.round(v.umbral_alarma * 10) / 10 });
    f.closest("article").querySelector("h2").textContent = eq.nombre;
    estado(salida, "Guardado: ideal " + formatTemp(eq.meta) + " o más frío, alarma si sube de " + formatTemp(eq.umbral_alarma) + ".", "ok");
    aviso("Cambios guardados en " + eq.nombre + ".");
  } catch (err) {
    estado(salida, err.message, "error");
  } finally {
    boton.disabled = false;
  }
}

/* ---------- Registrar cliente nuevo (ficha D-005) ----------
   La función "registrar-cliente" de Supabase vuelve a verificar la
   contraseña, crea el comercio y envía la invitación por correo. */
const secRegistro = document.querySelector("[data-registro]");
const formCliente = document.getElementById("form-cliente");
const estadoCliente = document.getElementById("cliente-estado");
if (typeof datos.registrarCliente === "function") secRegistro.hidden = false;

/** Las mismas reglas que revisa la función, para avisar antes de enviar. */
function validarCliente(c) {
  const digitos = c.telefono.replace(/\D/g, "").replace(/^506(?=\d{8}$)/, "");
  if (c.nombre.length < 2 || c.nombre.length > 80) return ["nombre", "Escriba el nombre del negocio (entre 2 y 80 caracteres)."];
  if (c.representante.length < 3) return ["representante", "Escriba el nombre del representante."];
  if (digitos.length !== 8) return ["telefono", "El teléfono debe tener 8 dígitos, por ejemplo 8888-8888."];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.correo)) return ["correo", "Revise el formato del correo."];
  if (!c.provincia) return ["provincia", "Elija la provincia."];
  if (c.direccion.length < 5) return ["direccion", "Escriba la dirección (cantón, distrito y señas)."];
  return null;
}

formCliente.addEventListener("submit", async (e) => {
  e.preventDefault();
  const el = formCliente.elements;
  const c = {
    nombre: el.nombre.value.trim(),
    tipo: el.tipo.value.trim(),
    representante: el.representante.value.trim(),
    telefono: el.telefono.value.trim(),
    correo: el.correo.value.trim().toLowerCase(),
    provincia: el.provincia.value,
    direccion: el.direccion.value.trim()
  };
  formCliente.querySelectorAll("[aria-invalid]").forEach((i) => i.removeAttribute("aria-invalid"));
  const problema = validarCliente(c);
  if (problema) {
    el[problema[0]].setAttribute("aria-invalid", "true");
    el[problema[0]].focus();
    return estado(estadoCliente, problema[1], "error");
  }
  if (!confirm("¿Registrar a «" + c.nombre + "» y enviar la invitación a " + c.correo + "?")) return;

  const boton = formCliente.querySelector('button[type="submit"]');
  boton.disabled = true;
  estado(estadoCliente, "Registrando y enviando la invitación…");
  try {
    await datos.registrarCliente(clave, c);
    formCliente.reset();
    estado(estadoCliente, "Listo: «" + c.nombre + "» quedó registrado y la invitación se envió a " + c.correo +
      ". Pídale al cliente que la active en las próximas 2 horas (si vence, puede pedir otro enlace en «¿Olvidaste tu contraseña?»).", "ok");
    aviso("Cliente registrado: " + c.nombre + ".");
  } catch (err) {
    estado(estadoCliente, err.message, "error");
  } finally {
    boton.disabled = false;
  }
});
