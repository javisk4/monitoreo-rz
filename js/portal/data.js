/* =========================================================
   Refrigeración RZ — Capa de datos del portal
   Las páginas SOLO usan este módulo. Según CONFIG.mode carga:
   - demo-data.js      → datos simulados en el navegador
   - data-supabase.js  → Supabase (Auth + Postgres + RLS + Realtime)
   - data-local.js     → servidor local de laboratorio (npm run servidor)

   Interfaz común de ambos proveedores (tiempos en ms epoch):
   - getSession()                       → { email, userId, demo } | null
   - signIn(email, password)            → sesión (lanza Error con mensaje para mostrar)
   - signInDemo()                       → sesión (solo modo demo)
   - signOut()
   - resetPassword(email)               → envía el enlace a crear-contrasena.html
   - verificarEnlace(tokenHash, tipo)   → sesión (enlace de activación o recuperación)
   - updatePassword(nueva)              → cambia la contraseña del usuario con sesión
   - getComercio()                      → { id, nombre, tipo, provincia, telefono_contacto }
   - listEquipos()                      → [{ id, nombre, tipo, perfil, umbral_alarma, meta,
                                             min_persistencia, min_sin_datos, device_id, activo }]
   - getLecturas(equipoId, desde, hasta?) → [{ t, temp }] ordenadas
   - listAlarmas({ equipoId?, estados?, desde? }) → [{ id, equipo_id, tipo, inicio, fin,
                                             valorMax, estado, revisada_por, revisada_en }]
                                             (las abiertas se incluyen siempre)
   - reconocerAlarma(alarmaId)
   - getBitacora(equipoId, desde, hasta?) → filas de stats.resumenDiario
   - subscribe({ onLectura, onAlarma })   → función para cancelar
   ========================================================= */

const METODOS = [
  "getSession", "signIn", "signInDemo", "signOut", "resetPassword",
  "verificarEnlace", "updatePassword",
  "getComercio", "listEquipos", "getLecturas", "listAlarmas",
  "reconocerAlarma", "getBitacora", "subscribe"
];

let configPromesa = null;
let proveedorPromesa = null;

/** Lee js/config.js; si no existe (repositorio recién clonado), usa el ejemplo en modo demo. */
export function getConfig() {
  if (!configPromesa) {
    configPromesa = import("../config.js")
      .catch(() => import("../config.example.js"))
      .then((m) => m.CONFIG);
  }
  return configPromesa;
}

/** Devuelve el proveedor de datos según la configuración (se crea una sola vez). */
export function obtenerDatos() {
  if (!proveedorPromesa) {
    proveedorPromesa = getConfig().then(async (config) => {
      let proveedor;
      if (config.mode === "supabase") {
        const { crearProveedorSupabase } = await import("./data-supabase.js");
        proveedor = await crearProveedorSupabase(config);
      } else if (config.mode === "local") {
        const { crearProveedorLocal } = await import("./data-local.js");
        proveedor = crearProveedorLocal(config);
      } else {
        const { crearProveedorDemo } = await import("./demo-data.js");
        proveedor = crearProveedorDemo(config);
      }
      // Garantiza que ambos modos cumplen la misma interfaz
      const faltan = METODOS.filter((m) => typeof proveedor[m] !== "function");
      if (faltan.length) throw new Error("El proveedor de datos no implementa: " + faltan.join(", "));
      return proveedor;
    });
  }
  return proveedorPromesa;
}
