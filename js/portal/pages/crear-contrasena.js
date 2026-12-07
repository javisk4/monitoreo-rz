/* =========================================================
   Refrigeración RZ — crear-contrasena.html
   Una sola página para tres casos (ficha D-005):
   1. ACTIVAR la cuenta  → enlace del correo de invitación
   2. RECUPERAR          → enlace de «¿Olvidaste tu contraseña?»
   3. MI CUENTA          → cambiar la contraseña con sesión iniciada
   Si el enlace venció (o no hay sesión), ofrece pedir uno nuevo.

   Formatos de enlace aceptados:
   - ?token_hash=…&type=invite|recovery  (plantillas de correo de RZ)
   - #access_token=…&type=…              (plantillas por defecto de Supabase)
   ========================================================= */

import { obtenerDatos } from "../data.js";

// Se lee ANTES de cargar Supabase, que limpia la dirección al procesar el enlace
const consulta = new URLSearchParams(location.search);
const fragmento = new URLSearchParams(location.hash.slice(1));
const tokenHash = consulta.get("token_hash");
const tipoEnlace = consulta.get("type") || fragmento.get("type");
const enlaceConError = fragmento.has("error_code") || fragmento.has("error");

const $ = (id) => document.getElementById(id);
const titulo = $("clave-titulo"), intro = $("clave-intro"), eyebrow = $("clave-eyebrow");
const formClave = $("form-clave"), formEnlace = $("form-enlace");
const nueva = $("nueva"), confirmar = $("confirmar"), actual = $("actual");

function textos(t, i, e) {
  titulo.textContent = t;
  intro.textContent = i;
  if (e) eyebrow.textContent = e;
}

function mostrarEstado(el, texto, tipo) {
  el.className = "form-status" + (tipo ? " is-" + tipo : "");
  el.textContent = texto;
}

function marcar(input, mensaje) {
  input.setAttribute("aria-invalid", mensaje ? "true" : "false");
  $(input.id + "-error").textContent = mensaje || "";
}

function limpiarDireccion() {
  history.replaceState(null, "", location.pathname);
}

function pedirEnlaceNuevo(t, i) {
  textos(t, i);
  formClave.hidden = true;
  formEnlace.hidden = false;
  $("ir-login").hidden = false;
}

const datos = await obtenerDatos();
let modo; // "activar" | "recuperar" | "cuenta"
let sesion = null;

if (datos.modo !== "supabase") {
  textos("No disponible en el demo",
    "En el demo y en el laboratorio no hay contraseñas. Con el servicio real, aquí el cliente crea o cambia su contraseña.");
  $("ir-login").hidden = false;
} else {
  try {
    if (tokenHash && tipoEnlace) sesion = await datos.verificarEnlace(tokenHash, tipoEnlace);
    else if (!enlaceConError) sesion = await datos.getSession();
  } catch (e) {
    console.error(e);
    sesion = null;
  }
  if (tokenHash || location.hash) limpiarDireccion();

  if (enlaceConError || ((tokenHash || tipoEnlace) && !sesion)) {
    pedirEnlaceNuevo("El enlace venció o ya se usó",
      "Por seguridad, cada enlace sirve una sola vez y vence en 24 horas. Escriba su correo y le enviamos uno nuevo.");
  } else if (!sesion) {
    pedirEnlaceNuevo("Crear una contraseña nueva",
      "Escriba el correo con el que entra al monitoreo y le enviaremos un enlace para crear su contraseña.");
  } else {
    modo = tipoEnlace === "invite" || tipoEnlace === "signup" ? "activar" : tipoEnlace === "recovery" ? "recuperar" : "cuenta";
    $("usuario").value = sesion.email;
    if (modo === "activar") {
      textos("Active su cuenta", "Bienvenido. Su usuario es " + sesion.email + ". Cree su contraseña personal para entrar al monitoreo.", "Bienvenido a Refrigeración RZ");
      $("boton-clave").textContent = "Activar mi cuenta";
    } else if (modo === "recuperar") {
      textos("Cree una contraseña nueva", "Usuario: " + sesion.email + ". Escriba su contraseña nueva dos veces.");
    } else {
      textos("Mi cuenta", "Usuario: " + sesion.email + ". Aquí puede cambiar su contraseña cuando quiera.", "Portal de clientes");
      $("campo-actual").hidden = false;
      actual.required = true;
      $("boton-clave").textContent = "Cambiar contraseña";
      $("volver").hidden = false;
    }
    formClave.hidden = false;
    (modo === "cuenta" ? actual : nueva).focus();
  }
}

/* ---------- Mostrar u ocultar lo escrito ---------- */
$("mostrar").addEventListener("change", (e) => {
  const tipo = e.target.checked ? "text" : "password";
  [actual, nueva, confirmar].forEach((i) => { i.type = tipo; });
});

/* ---------- Guardar la contraseña ---------- */
formClave.addEventListener("submit", async (e) => {
  e.preventDefault();
  const estado = $("estado-clave");
  mostrarEstado(estado, "");
  if (modo === "cuenta") marcar(actual, actual.value ? "" : "Escriba su contraseña actual.");
  const v = nueva.value;
  marcar(nueva,
    !v ? "Escriba la contraseña nueva." :
    v.length < 8 ? "Debe tener al menos 8 caracteres." :
    !/[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(v) || !/\d/.test(v) ? "Use letras y números." : "");
  marcar(confirmar, !confirmar.value ? "Repita la contraseña nueva." : confirmar.value !== v ? "Las dos contraseñas no coinciden." : "");
  const invalido = formClave.querySelector('[aria-invalid="true"]');
  if (invalido) { invalido.focus(); return; }

  const boton = formClave.querySelector('button[type="submit"]');
  boton.disabled = true;
  mostrarEstado(estado, "Guardando…");
  try {
    if (modo === "cuenta") {
      try {
        await datos.signIn(sesion.email, actual.value);
      } catch {
        marcar(actual, "La contraseña actual no es correcta.");
        actual.focus();
        mostrarEstado(estado, "");
        boton.disabled = false;
        return;
      }
    }
    await datos.updatePassword(v);
    formClave.reset();
    [actual, nueva, confirmar].forEach((i) => { i.type = "password"; });
    if (modo === "cuenta") {
      mostrarEstado(estado, "Listo: su contraseña se cambió. Úsela la próxima vez que entre.", "ok");
      boton.disabled = false;
    } else {
      formClave.hidden = true;
      $("listo").hidden = false;
      textos(modo === "activar" ? "¡Cuenta activada!" : "¡Contraseña guardada!",
        "Desde ahora entra con su correo " + sesion.email + " y la contraseña que acaba de crear.");
    }
  } catch (err) {
    mostrarEstado(estado, err.message, "error");
    boton.disabled = false;
  }
});

/* ---------- Pedir un enlace nuevo ---------- */
formEnlace.addEventListener("submit", async (e) => {
  e.preventDefault();
  const correo = $("correo"), estado = $("estado-enlace");
  mostrarEstado(estado, "");
  marcar(correo, correo.validity.valueMissing ? "Escriba su correo." : correo.validity.typeMismatch ? "Revise el formato del correo." : "");
  if (correo.getAttribute("aria-invalid") === "true") { correo.focus(); return; }
  const boton = formEnlace.querySelector("button");
  boton.disabled = true;
  try {
    await datos.resetPassword(correo.value.trim());
    mostrarEstado(estado, "Si el correo está registrado, le enviamos un enlace. Revise también la carpeta de spam.", "ok");
  } catch (err) {
    mostrarEstado(estado, err.message, "error");
  } finally {
    boton.disabled = false;
  }
});
