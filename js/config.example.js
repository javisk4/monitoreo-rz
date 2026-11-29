/* =========================================================
   Refrigeración RZ — Configuración del portal (EJEMPLO)
   1. Copia este archivo como js/config.js
   2. Ajusta los valores. js/config.js NO se sube a Git.

   SEGURIDAD: aquí solo va la "anon key" pública de Supabase,
   protegida por Row Level Security. NUNCA pongas la service_role
   key ni otros secretos en archivos del navegador.
   ========================================================= */

export const CONFIG = {
  // "demo": datos simulados en el navegador, sin backend.
  // "supabase": datos reales del proyecto configurado abajo.
  mode: "demo",

  supabaseUrl: "https://TU-PROYECTO.supabase.co",
  supabaseAnonKey: "TU-ANON-KEY",

  // Clave PÚBLICA para los avisos push (npm.cmd run claves-push). Vacía = sin avisos.
  vapidPublicKey: "",

  // Sonido de las alarmas activado por defecto (cada usuario puede cambiarlo)
  sonido: false
};
