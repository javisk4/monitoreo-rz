/* =========================================================
   Refrigeración RZ — clientes.html
   Solo para el administrador RZ (fichas D-005 y D-009):
   lista de comercios registrados y registro de clientes nuevos.
   Los equipos del cliente elegido se ajustan en configuracion.html.
   ========================================================= */

import { iniciarPortal, revisarAlarmas, aviso, esc } from "../ui.js";

const ctx = await iniciarPortal();
const { datos } = ctx;
document.getElementById("main").setAttribute("aria-busy", "false");
datos.listAlarmas().then((a) => revisarAlarmas(ctx, a)).catch(() => {});

// Un cliente (o el laboratorio local) que llegue aquí por un enlace vuelve al panel
if (typeof datos.registrarCliente !== "function") {
  document.querySelector("[data-solo-nube]").hidden = false;
  await new Promise(() => {}); // la página no sigue
}
if (!ctx.comercio.admin) {
  location.replace("portal.html");
  await new Promise(() => {});
}

function estado(el, texto, tipo) {
  el.className = "form-status" + (tipo ? " is-" + tipo : "");
  el.textContent = texto;
}

/* ---------- Clientes registrados ---------- */
const secLista = document.querySelector("[data-lista]");
const lista = document.querySelector("[data-clientes]");
function pintarLista() {
  const comercios = [...(ctx.comercio.comercios || [])].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  lista.innerHTML = comercios.length
    ? comercios.map((c) => {
        const linea1 = [c.tipo, c.provincia].filter(Boolean).join(" · ");
        const linea2 = [c.representante, c.telefono_contacto].filter(Boolean).join(" · ");
        return "<li><strong>" + esc(c.nombre) + "</strong>" +
          (linea1 ? "<span>" + esc(linea1) + "</span>" : "") +
          (linea2 ? "<span>" + esc(linea2) + "</span>" : "") + "</li>";
      }).join("")
    : "<li>Todavía no hay clientes registrados.</li>";
  secLista.hidden = false;
}
pintarLista();
document.querySelector("[data-registro]").hidden = false;

/* ---------- Registrar cliente nuevo (ficha D-005) ----------
   La función "registrar-cliente" de Supabase revisa que quien llama sea
   el administrador, crea el comercio y envía la invitación por correo. */
const formCliente = document.getElementById("form-cliente");
const estadoCliente = document.getElementById("cliente-estado");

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
    await datos.registrarCliente("", c); // sin contraseña: basta la sesión de administrador (D-009)
    formCliente.reset();
    estado(estadoCliente, "Listo: «" + c.nombre + "» quedó registrado y la invitación se envió a " + c.correo +
      ". Pídale al cliente que la active en las próximas 2 horas (si vence, puede pedir otro enlace en «¿Olvidaste tu contraseña?»).", "ok");
    aviso("Cliente registrado: " + c.nombre + ".");
    ctx.comercio.comercios?.push({ nombre: c.nombre, tipo: c.tipo, provincia: c.provincia, representante: c.representante, telefono_contacto: c.telefono });
    pintarLista();
  } catch (err) {
    estado(estadoCliente, err.message, "error");
  } finally {
    boton.disabled = false;
  }
});
