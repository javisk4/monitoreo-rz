// =========================================================
// Refrigeración RZ — Edge Function "ingesta"
// Recibe las lecturas de los nodos ESP32. Contrato: docs/esp32-api.md
//
// Despliegue (sin verificación JWT: el nodo se autentica con su token propio,
// nunca con credenciales de usuario):
//   supabase functions deploy ingesta --no-verify-jwt
//
// ESTADO: esqueleto documentado, NO probado (falta proyecto Supabase).
// =========================================================

import { createClient } from "jsr:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, // solo existe en el servidor
);

const MAX_LECTURAS = 288;                    // 24 h de lecturas acumuladas por petición
const MAX_ADELANTO_MS = 2 * 60 * 1000;       // tolerancia de reloj del nodo hacia el futuro
const MAX_ATRASO_MS = 30 * 24 * 3600 * 1000; // no aceptar lecturas más viejas que la retención
const TEMP_MIN = -50, TEMP_MAX = 60;         // rango físico de la sonda DS18B20 en este uso

function respuesta(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { "Content-Type": "application/json" },
  });
}

async function sha256Hex(texto: string) {
  const datos = new TextEncoder().encode(texto);
  const hash = await crypto.subtle.digest("SHA-256", datos);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Comparación en tiempo constante para no filtrar información del token
function igualesSeguro(a: string, b: string) {
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return dif === 0;
}

// ts: segundos epoch (número) o texto ISO 8601. Sin ts → hora del servidor.
function parsearTiempo(ts: unknown, ahora: number): number | null {
  if (ts === undefined || ts === null) return ahora;
  if (typeof ts === "number" && Number.isFinite(ts)) return Math.round(ts * 1000);
  if (typeof ts === "string") {
    const t = Date.parse(ts);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return respuesta({ error: "Usa POST." }, 405);

  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = await req.json();
  } catch {
    return respuesta({ error: "El cuerpo no es JSON válido." }, 400);
  }

  const deviceId = typeof cuerpo.device_id === "string" ? cuerpo.device_id : "";
  const token = req.headers.get("x-device-token") ?? "";
  if (!deviceId || !token) return respuesta({ error: "Faltan device_id o X-Device-Token." }, 401);

  // Acepta una lectura suelta o un lote (lecturas acumuladas tras un corte de internet)
  const entrada = Array.isArray(cuerpo.lecturas)
    ? cuerpo.lecturas
    : [{ ts: cuerpo.ts, temperatura_c: cuerpo.temperatura_c }];
  if (entrada.length === 0 || entrada.length > MAX_LECTURAS) {
    return respuesta({ error: `Envía entre 1 y ${MAX_LECTURAS} lecturas.` }, 400);
  }

  const { data: disp, error: errDisp } = await supabase
    .from("dispositivos")
    .select("device_id, equipo_id, token_hash, activo")
    .eq("device_id", deviceId)
    .maybeSingle();
  if (errDisp) return respuesta({ error: "Error interno." }, 500);

  // Misma respuesta para "no existe" y "token incorrecto"
  if (!disp || !disp.activo || !disp.equipo_id || !igualesSeguro(await sha256Hex(token), disp.token_hash)) {
    return respuesta({ error: "No autorizado." }, 401);
  }

  const ahora = Date.now();
  const filas: { equipo_id: string; temperatura_c: number; registrado_en: string }[] = [];
  const rechazadas: { indice: number; motivo: string }[] = [];

  entrada.forEach((l: Record<string, unknown>, indice: number) => {
    const t = parsearTiempo(l?.ts, ahora);
    const temp = Number(l?.temperatura_c);
    if (t === null) return rechazadas.push({ indice, motivo: "ts inválido" });
    if (t > ahora + MAX_ADELANTO_MS) return rechazadas.push({ indice, motivo: "ts en el futuro" });
    if (t < ahora - MAX_ATRASO_MS) return rechazadas.push({ indice, motivo: "ts demasiado antiguo" });
    if (!Number.isFinite(temp) || temp < TEMP_MIN || temp > TEMP_MAX) {
      return rechazadas.push({ indice, motivo: "temperatura fuera de rango (posible sonda desconectada)" });
    }
    filas.push({ equipo_id: disp.equipo_id, temperatura_c: Math.round(temp * 100) / 100, registrado_en: new Date(t).toISOString() });
  });

  if (filas.length) {
    // Las lecturas repetidas (mismo equipo y misma hora) se ignoran: reenviar es seguro
    const { error } = await supabase
      .from("lecturas")
      .upsert(filas, { onConflict: "equipo_id,registrado_en", ignoreDuplicates: true });
    if (error) return respuesta({ error: "No se pudieron guardar las lecturas." }, 500);

    const ultima = filas.reduce((m, f) => (f.registrado_en > m ? f.registrado_en : m), filas[0].registrado_en);
    // Solo avanza: un lote viejo reenviado no retrocede la hora del último dato
    await supabase.from("equipos")
      .update({ ultimo_dato_en: ultima })
      .eq("id", disp.equipo_id)
      .or(`ultimo_dato_en.is.null,ultimo_dato_en.lt.${ultima}`);
  }
  await supabase.from("dispositivos").update({ ultimo_contacto: new Date(ahora).toISOString() }).eq("device_id", deviceId);

  return respuesta({
    aceptadas: filas.length,
    rechazadas,
    servidor_ts: Math.floor(ahora / 1000), // el nodo puede usarlo para corregir su reloj
  }, filas.length ? 201 : 422);
});
