/* =========================================================
   Refrigeración RZ — Utilidades de interfaz del portal
   Encabezado, contador de alarmas, avisos, estados y panel demo.
   ========================================================= */

import { requireSession, cerrarSesion } from "./auth.js";
import { getConfig } from "./data.js";
import { PERFILES, TIPOS } from "./rules.js";
import { formatTemp, formatFechaHora, formatHace } from "./format.js";
import {
  registrarNotificador, notificadorConsola, crearNotificadorPantalla,
  notificarNuevas
} from "./notify.js";

/** Escapa texto para insertarlo en HTML. */
export function esc(texto) {
  return String(texto ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/** Ícono del sprite de main.js. */
export function icono(nombre, clase = "") {
  return '<svg class="icon ' + clase + '" aria-hidden="true"><use href="#i-' + nombre + '"></use></svg>';
}

/** "Refrigeración · Res, cerdo, vísceras y embutidos" */
export function descripcionEquipo(equipo) {
  const perfil = PERFILES[equipo.perfil];
  return TIPOS[equipo.tipo] + (perfil && equipo.tipo === "refrigeracion" ? " · " + perfil.nombre : "");
}

/* Textos de meta y alarma en palabras, sin símbolos ≤ > (con números
   negativos confunden): "Ideal: −18,0 °C o más frío", "Alarma si sube de −12,0 °C". */
export const textoMeta = (equipo) => "Ideal: " + formatTemp(equipo.meta) + " o más frío";
export const textoAlarma = (equipo) => "Alarma si sube de " + formatTemp(equipo.umbral_alarma);

/** Chips de meta y umbral, con estilos distintos. */
export function limitesHTML(equipo) {
  return (
    '<span class="limite limite--meta">' + icono("check", "icon--sm") + textoMeta(equipo) + "</span>" +
    '<span class="limite limite--umbral">' + icono("bell", "icon--sm") + textoAlarma(equipo) + "</span>"
  );
}

/** "Último dato" en dos líneas: la hora y, debajo, hace cuánto. */
export function ultimoDatoHTML(t, ahora) {
  return '<span class="ultimo-dato__hora">Último dato: ' + formatFechaHora(t, ahora) + "</span>" +
    '<span class="ultimo-dato__hace">' + formatHace(t, ahora) + "</span>";
}

/** Estado con ícono + texto (nunca solo color). */
export function estadoHTML(estado, detalle = "") {
  const mapa = {
    ok: { clase: "ok", icono: "check", texto: "OK" },
    alerta: { clase: "alerta", icono: "alert", texto: "Alerta: temperatura alta" },
    sin_datos: { clase: "sin-datos", icono: "wifioff", texto: "Sin datos" },
    pausa: { clase: "pausa", icono: "power", texto: "En mantenimiento" }
  };
  const e = mapa[estado];
  // El detalle va en su propia línea, fuera de la píldora, para que no se parta en móvil
  const texto = detalle.replace(/^\s*·\s*/, "");
  return '<span class="estado estado--' + e.clase + '">' + icono(e.icono, "icon--sm") + e.texto + "</span>" +
    (texto ? '<span class="estado__detalle">' + esc(texto.charAt(0).toUpperCase() + texto.slice(1)) + "</span>" : "");
}

/** Etiqueta del estado de una alarma. */
export function estadoAlarmaHTML(estado) {
  const mapa = {
    activa: { icono: "alert", texto: "Activa" },
    reconocida: { icono: "check", texto: "Revisada" },
    resuelta: { icono: "shield", texto: "Resuelta" }
  };
  const e = mapa[estado];
  return '<span class="alarma-estado alarma-estado--' + estado + '">' + icono(e.icono, "icon--sm") + e.texto + "</span>";
}

export function tipoAlarmaTexto(tipo) {
  return tipo === "sin_datos" ? "Sin datos" : "Temperatura alta";
}

/**
 * Envuelve la función que dibuja la página: nunca corre dos veces a la vez
 * y, si llega una actualización a medio dibujo, vuelve a dibujar al final.
 */
export function crearRepintado(dibujar) {
  let corriendo = false;
  let pendiente = false;
  return async function repintar() {
    if (corriendo) {
      pendiente = true;
      return;
    }
    corriendo = true;
    try {
      await dibujar();
    } catch (e) {
      console.error(e);
      aviso("No pudimos actualizar los datos. Reintentamos en un momento.", "info");
    } finally {
      corriendo = false;
      if (pendiente) {
        pendiente = false;
        repintar();
      }
    }
  };
}

/* ---------- Avisos en pantalla ---------- */
export function aviso(texto, tipo = "info") {
  const zona = document.getElementById("avisos");
  if (!zona) return;
  const el = document.createElement("div");
  el.className = "aviso aviso--" + tipo;
  el.setAttribute("role", tipo === "alarma" ? "alert" : "status");
  el.innerHTML = icono(tipo === "alarma" ? "alert" : "check") + "<p></p>" +
    '<button type="button" class="aviso__cerrar" aria-label="Cerrar aviso">' + icono("close", "icon--sm") + "</button>";
  el.querySelector("p").textContent = texto;
  el.querySelector("button").addEventListener("click", () => el.remove());
  zona.appendChild(el);
  setTimeout(() => el.remove(), tipo === "alarma" ? 15000 : 5000);
}

/* ---------- Arranque común de cada página protegida ---------- */
export async function iniciarPortal() {
  const { datos, sesion } = await requireSession();
  const config = await getConfig();

  document.querySelectorAll("[data-logout]").forEach((b) => b.addEventListener("click", cerrarSesion));
  document.querySelectorAll("[data-usuario]").forEach((el) => {
    el.textContent = sesion.email;
    // Con el servicio real, el correo lleva a «Mi cuenta» (cambiar la contraseña)
    if (datos.modo === "supabase") {
      const enlace = document.createElement("a");
      enlace.href = "crear-contrasena.html";
      enlace.className = el.className + " portal-cuenta__enlace";
      enlace.title = "Mi cuenta (" + sesion.email + "): cambiar contraseña";
      enlace.innerHTML = icono("user", "icon--sm") + " <span>Mi cuenta</span>";
      el.replaceWith(enlace);
    }
  });
  if (datos.modo === "demo") document.querySelectorAll("[data-demo-strip]").forEach((el) => { el.hidden = false; });
  if (datos.modo === "local") {
    document.querySelectorAll("[data-demo-strip]").forEach((el) => {
      el.hidden = false;
      el.querySelector("span").innerHTML = "<strong>Modo laboratorio:</strong> datos reales del servidor local (sensores o simulador).";
      el.querySelector("a")?.remove();
    });
  }

  let comercio, equipos;
  try {
    [comercio, equipos] = await Promise.all([datos.getComercio(), datos.listEquipos()]);
  } catch (e) {
    // Sin comercio asignado, sin clientes o sin conexión: mensaje en vez de página en blanco
    console.error(e);
    document.body.classList.remove("portal-cargando");
    const main = document.getElementById("main");
    main.setAttribute("aria-busy", "false");
    main.innerHTML = '<div class="container portal-contenido"><div class="card portal-error"><h1>No pudimos cargar el monitoreo</h1><p></p>' +
      '<p><a class="btn btn--primary" href="https://wa.me/50671738080" target="_blank" rel="noopener">' + icono("whatsapp") + " Escribir por WhatsApp</a></p></div></div>";
    main.querySelector(".portal-error p").textContent = e.message || "Intente de nuevo en un momento.";
    return new Promise(() => {}); // la página no sigue
  }
  // En la nube, "Configuración" es solo del administrador RZ (ficha D-009)
  if (typeof datos.esAdministrador === "function" && !comercio.admin) {
    document.querySelectorAll('a[href="configuracion.html"], a[href="clientes.html"]').forEach((a) => (a.closest("li") || a).remove());
  }
  // El administrador tiene además la página "Clientes" (registro de clientes nuevos)
  if (comercio.admin) {
    document.querySelectorAll(".site-nav ul").forEach((ul) => {
      if (ul.querySelector('a[href="clientes.html"]')) return;
      const li = document.createElement("li");
      li.innerHTML = '<a href="clientes.html">' + icono("user") + " Clientes</a>";
      ul.appendChild(li);
    });
  }
  document.querySelectorAll("[data-comercio]").forEach((el) => {
    if (!comercio.admin) {
      el.textContent = comercio.nombre;
      return;
    }
    // Administrador de RZ: lista para elegir el cliente con el que trabaja
    el.classList.add("cliente-admin");
    el.innerHTML = '<label>' + icono("user", "icon--sm") + ' Administrador RZ · Cliente: <select data-elegir-cliente></select></label>';
    const lista = el.querySelector("select");
    comercio.comercios.forEach((c) => {
      const op = new Option(c.nombre, c.id, false, c.id === comercio.id);
      lista.add(op);
    });
    lista.addEventListener("change", () => {
      datos.elegirCliente(lista.value);
      location.reload();
    });
  });

  registrarNotificador(notificadorConsola);
  registrarNotificador(crearNotificadorPantalla(aviso));

  document.body.classList.remove("portal-cargando");
  const equiposPorId = new Map(equipos.map((e) => [e.id, e]));

  /* Con cada aviso de tiempo real se vuelve a leer la configuración de los
     equipos (por ejemplo, si entró o salió del modo presentación). Se
     actualizan los mismos objetos, así las páginas no tienen que hacer nada. */
  async function refrescarEquipos() {
    try {
      for (const nuevo of await datos.listEquipos()) {
        const actual = equiposPorId.get(nuevo.id);
        if (actual) {
          delete actual.presentacion_hasta;
          Object.assign(actual, nuevo);
        }
      }
    } catch (e) {
      console.warn("No se pudo refrescar la configuración de los equipos", e);
    }
  }
  const suscribir = datos.subscribe.bind(datos);
  datos.subscribe = ({ onLectura, onAlarma } = {}) => suscribir({
    onLectura: onLectura && (async (l) => { await refrescarEquipos(); onLectura(l); }),
    onAlarma: onAlarma && (async () => { await refrescarEquipos(); onAlarma(); })
  });

  return { datos, sesion, config, comercio, equipos, equiposPorId };
}

/** Actualiza el contador del menú y avisa las alarmas activas nuevas. */
export async function revisarAlarmas(ctx, alarmas) {
  const activas = alarmas.filter((a) => a.estado === "activa").length;
  document.querySelectorAll("[data-alarmas-badge]").forEach((el) => {
    el.textContent = activas;
    el.hidden = activas === 0;
    el.setAttribute("aria-label", activas + (activas === 1 ? " alarma activa" : " alarmas activas"));
  });
  await notificarNuevas(alarmas, ctx.equiposPorId, ctx.comercio);
}

/* ---------- Panel "Simular" (solo modo demo) ---------- */
export function montarPanelDemo(contenedor, datos) {
  if (!contenedor || datos.modo !== "demo" || !datos.simulacion) return;
  contenedor.hidden = false;
  const acciones = {
    corte: () => {
      datos.simulacion.cortarSenal();
      aviso("Simulado: el nodo del Congelador 1 dejó de reportar hace 20 min.");
    },
    puerta: () => {
      datos.simulacion.abrirPuerta();
      aviso("Simulado: la puerta del Congelador 2 quedó abierta 10 min. Es un pico corto: no dispara alarma.");
    },
    restablecer: () => {
      datos.simulacion.restablecer();
      aviso("El demo volvió al escenario inicial.");
    }
  };
  contenedor.querySelectorAll("[data-simular]").forEach((b) => {
    b.addEventListener("click", () => acciones[b.dataset.simular]());
  });
}
