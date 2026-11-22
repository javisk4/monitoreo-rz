/* Refrigeración RZ — login.html */

import { obtenerDatos } from "../data.js";
import { destinoSeguro } from "../auth.js";

const datos = await obtenerDatos();
const destino = destinoSeguro(new URLSearchParams(location.search).get("next"));

// Si ya hay sesión, no hace falta volver a entrar
if (await datos.getSession()) location.replace(destino);

const form = document.getElementById("login-form");
const correo = document.getElementById("correo");
const clave = document.getElementById("clave");
const estado = document.getElementById("login-estado");
const botonDemo = document.getElementById("entrar-demo");

if (datos.modo === "demo") {
  document.querySelectorAll("[data-solo-demo]").forEach((el) => { el.hidden = false; });
} else if (datos.modo === "local") {
  // Servidor local de laboratorio: acceso rápido para ver los datos de los sensores
  document.querySelectorAll("[data-solo-demo]").forEach((el) => { el.hidden = false; });
  document.getElementById("demo-titulo").textContent = "Servidor local del laboratorio";
  document.getElementById("demo-titulo").nextElementSibling.textContent =
    "Vea las lecturas que envían los sensores (o el simulador) a este servidor. Datos reales, sin contraseña.";
  botonDemo.lastChild.textContent = " Entrar al laboratorio";
} else {
  botonDemo.closest("[data-solo-demo]").remove();
}

function mostrar(texto, tipo) {
  estado.className = "form-status" + (tipo ? " is-" + tipo : "");
  estado.textContent = texto;
}

function marcar(input, mensaje) {
  const error = document.getElementById(input.id + "-error");
  input.setAttribute("aria-invalid", mensaje ? "true" : "false");
  error.textContent = mensaje || "";
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  mostrar("");
  marcar(correo, correo.validity.valueMissing ? "Escribe tu correo." : correo.validity.typeMismatch ? "Revisa el formato del correo." : "");
  marcar(clave, clave.validity.valueMissing ? "Escribe tu contraseña." : "");
  const invalido = form.querySelector('[aria-invalid="true"]');
  if (invalido) {
    invalido.focus();
    return;
  }

  const boton = form.querySelector('button[type="submit"]');
  boton.disabled = true;
  mostrar("Entrando…");
  try {
    await datos.signIn(correo.value.trim(), clave.value);
    location.replace(destino);
  } catch (err) {
    mostrar(err.message, "error");
    boton.disabled = false;
  }
});

document.getElementById("olvido").addEventListener("click", async () => {
  if (datos.modo !== "supabase") {
    mostrar("En el demo no hay contraseñas que recuperar. Con el servicio real te llega un correo para crear una nueva.", "ok");
    return;
  }
  if (!correo.value.trim() || !correo.checkValidity()) {
    marcar(correo, "Escribe tu correo y vuelve a tocar «¿Olvidaste tu contraseña?».");
    correo.focus();
    return;
  }
  try {
    await datos.resetPassword(correo.value.trim());
    mostrar("Si el correo está registrado, te enviamos un enlace para crear una contraseña nueva.", "ok");
  } catch (err) {
    mostrar(err.message, "error");
  }
});

botonDemo.addEventListener("click", async () => {
  await datos.signInDemo();
  location.replace(destino);
});
