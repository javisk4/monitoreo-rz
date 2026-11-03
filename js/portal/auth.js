/* =========================================================
   Refrigeración RZ — Sesión del portal
   ========================================================= */

import { obtenerDatos } from "./data.js";

// Solo se permite volver a páginas propias del sitio (evita redirecciones abiertas)
const PAGINA_PROPIA = /^[a-z-]+\.html(\?[\w=&%.-]*)?$/;

/** Página a la que se vuelve después de iniciar sesión. */
export function destinoSeguro(next) {
  return next && PAGINA_PROPIA.test(next) && !next.startsWith("login.html") ? next : "portal.html";
}

/**
 * Exige sesión. Si no hay, redirige a login.html?next=<página actual>
 * y nunca resuelve (la página deja de ejecutarse).
 */
export async function requireSession() {
  const datos = await obtenerDatos();
  const sesion = await datos.getSession();
  if (!sesion) {
    const actual = location.pathname.split("/").pop() + location.search;
    location.replace("login.html?next=" + encodeURIComponent(actual));
    return new Promise(() => {});
  }
  return { datos, sesion };
}

export async function cerrarSesion() {
  const datos = await obtenerDatos();
  await datos.signOut();
  location.replace("login.html");
}
