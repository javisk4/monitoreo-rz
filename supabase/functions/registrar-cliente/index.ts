// =========================================================
// Refrigeración RZ: Edge Function "registrar-cliente" (ficha D-005)
// El técnico de RZ registra un cliente nuevo desde configuracion.html:
//   1. Verifica la contraseña de configuración COMO el usuario que llama.
//      Así cuenta para el bloqueo de 5 intentos de verificar_clave_admin.
//   2. Crea el comercio con sus datos básicos.
//   3. Envía la invitación: el correo de la plantilla "Invite user" lleva a
//      crear-contrasena.html, donde el cliente crea su contraseña.
//   4. Une el usuario nuevo con su comercio (rol "dueño").
// Si algo falla a medio camino, deshace lo creado.
//
// Publicación: Supabase → Edge Functions → Deploy a new function → Via editor,
// nombre "registrar-cliente", pegar este archivo, Deploy.
// Luego, en Details: "Verify JWT" APAGADO (la función revisa la sesión sola).
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase solo.
// =========================================================
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const SERVICIO = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PAGINA_CLAVE = "https://refrigeracionrz.com/crear-contrasena.html";
const ORIGENES = ["https://refrigeracionrz.com", "http://127.0.0.1:5500", "http://localhost:5500"];
const PROVINCIAS = ["San José", "Cartago", "Heredia"];

function cors(req: Request) {
  const origen = req.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGENES.includes(origen) ? origen : ORIGENES[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
}

// Siempre se responde 200 con { ok, error }: la página muestra el mensaje tal cual
function respuesta(req: Request, cuerpo: Record<string, unknown>) {
  return new Response(JSON.stringify(cuerpo), {
    headers: { ...cors(req), "Content-Type": "application/json; charset=utf-8" }
  });
}
const fallo = (req: Request, error: string) => respuesta(req, { ok: false, error });

const texto = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return fallo(req, "Método no permitido.");

  const autorizacion = req.headers.get("Authorization");
  const apikey = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!autorizacion) return fallo(req, "Inicie sesión primero.");

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return fallo(req, "Datos inválidos."); }

  // 1. Contraseña de configuración, verificada como el usuario que llama
  const comoUsuario = createClient(URL_SB, apikey, {
    global: { headers: { Authorization: autorizacion } },
    auth: { persistSession: false }
  });
  const { data: claveOk, error: errClave } = await comoUsuario.rpc("verificar_clave_admin", { p_clave: String(b.clave ?? "") });
  if (errClave) return fallo(req, errClave.message);
  if (claveOk !== true) return fallo(req, "Contraseña de configuración incorrecta.");

  // 2. Validaciones (las mismas que revisa la página)
  const nombre = texto(b.nombre);
  const tipo = texto(b.tipo);
  const representante = texto(b.representante);
  const telefono = texto(b.telefono);
  const digitos = telefono.replace(/\D/g, "").replace(/^506(?=\d{8}$)/, "");
  const provincia = texto(b.provincia);
  const direccion = texto(b.direccion);
  const correo = texto(b.correo).toLowerCase();

  if (nombre.length < 2 || nombre.length > 80) return fallo(req, "El nombre del negocio debe tener entre 2 y 80 caracteres.");
  if (tipo.length > 40) return fallo(req, "El tipo de negocio es muy largo (máximo 40 caracteres).");
  if (representante.length < 3 || representante.length > 80) return fallo(req, "Escriba el nombre del representante (entre 3 y 80 caracteres).");
  if (digitos.length !== 8) return fallo(req, "El teléfono debe tener 8 dígitos, por ejemplo 8888-8888.");
  if (!PROVINCIAS.includes(provincia)) return fallo(req, "Elija la provincia: San José, Cartago o Heredia.");
  if (direccion.length < 5 || direccion.length > 200) return fallo(req, "Escriba la dirección (entre 5 y 200 caracteres).");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return fallo(req, "Revise el formato del correo.");

  const admin = createClient(URL_SB, SERVICIO, { auth: { persistSession: false } });

  // 3. Crear el comercio
  const { data: comercio, error: errComercio } = await admin.from("comercios").insert({
    nombre, tipo: tipo || null, representante, provincia, direccion,
    telefono_contacto: digitos.slice(0, 4) + "-" + digitos.slice(4)
  }).select("id").single();
  if (errComercio) {
    console.error(errComercio);
    return fallo(req, "No se pudo crear el comercio. ¿Ya se actualizó la base de datos (schema.sql)?");
  }

  // 4. Invitación por correo
  const { data: inv, error: errInv } = await admin.auth.admin.inviteUserByEmail(correo, {
    redirectTo: PAGINA_CLAVE,
    data: { comercio: nombre, representante }
  });
  if (errInv || !inv?.user) {
    await admin.from("comercios").delete().eq("id", comercio.id);
    console.error(errInv);
    if (/already|registered|exists/i.test(errInv?.message ?? "")) {
      return fallo(req, "Ese correo ya tiene una cuenta en el sistema. Use otro correo.");
    }
    if (/rate limit/i.test(errInv?.message ?? "")) {
      return fallo(req, "Se enviaron muchos correos seguidos. Espere unos minutos e intente de nuevo.");
    }
    return fallo(req, "No se pudo enviar la invitación. Revise el correo e intente de nuevo.");
  }

  // 5. Unir el usuario con su comercio
  const { error: errUnion } = await admin.from("usuarios_comercio").insert({
    user_id: inv.user.id, comercio_id: comercio.id, rol: "dueño"
  });
  if (errUnion) {
    console.error(errUnion);
    await admin.auth.admin.deleteUser(inv.user.id);
    await admin.from("comercios").delete().eq("id", comercio.id);
    return fallo(req, "No se pudo terminar el registro. Intente de nuevo.");
  }

  return respuesta(req, { ok: true, comercio_id: comercio.id, correo });
});
