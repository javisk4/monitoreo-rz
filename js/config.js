/* Configuración del portal: datos reales en Supabase.
   Ver js/config.example.js para la explicación de cada valor.
   La clave "publishable" es pública por diseño: los datos los protege
   la seguridad por usuario (Row Level Security) en Supabase. */

export const CONFIG = {
  mode: "supabase",
  supabaseUrl: "https://lmxvqpfclzxtwbuhvkjt.supabase.co",
  supabaseAnonKey: "sb_publishable_kDbs-UTkNb287E7_ZBwK3A_uvT93jGf",

  // Clave PÚBLICA para los avisos push (paso A7). Vacía = sin avisos por ahora.
  vapidPublicKey: "BECUTofkzw5TgLS7VSUAL_hXqWnW5BSCi4nld7JNxjz4Okkj6YPWnEpD-LhjhOSbA34ySy1xiZSgl9Ut3UQprY8"
};
