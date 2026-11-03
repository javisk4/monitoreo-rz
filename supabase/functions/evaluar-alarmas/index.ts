// =========================================================
// Refrigeración RZ — Edge Function "evaluar-alarmas"
// La llama pg_cron cada 5 minutos (ver supabase/schema.sql, sección 5).
// Abre y cierra alarmas con las MISMAS reglas del portal (rules.js), así
// "sin datos" se detecta aunque nadie tenga el portal abierto.
//
// Antes de desplegar, copia las reglas del sitio a _shared:
//   Copy-Item js/portal/rules.js supabase/functions/_shared/rules.js
//   supabase secrets set CRON_SECRET=<el mismo valor guardado en Vault>
//   supabase functions deploy evaluar-alarmas --no-verify-jwt
//
// ESTADO: esqueleto documentado, NO probado (falta proyecto Supabase).
// =========================================================

import { createClient } from "jsr:@supabase/supabase-js@2";
import { detectarAlarmas } from "../_shared/rules.js";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const VENTANA_MS = 24 * 3600 * 1000; // lecturas que se revisan en cada pasada

Deno.serve(async (req) => {
  // Solo pg_cron conoce este secreto
  if (!CRON_SECRET || req.headers.get("authorization") !== `Bearer ${CRON_SECRET}`) {
    return new Response("No autorizado", { status: 401 });
  }

  const ahora = Date.now();
  const { data: equipos, error } = await supabase.from("equipos").select("*").eq("activo", true);
  if (error) return new Response("Error leyendo equipos", { status: 500 });

  const resumen = { abiertas: 0, cerradas: 0 };

  for (const eq of equipos ?? []) {
    const equipo = {
      ...eq,
      umbral_alarma: Number(eq.umbral_alarma),
      meta: Number(eq.meta),
      min_persistencia: Number(eq.min_persistencia),
      min_sin_datos: Number(eq.min_sin_datos),
    };

    const { data: filas } = await supabase
      .from("lecturas")
      .select("registrado_en, temperatura_c")
      .eq("equipo_id", eq.id)
      .gte("registrado_en", new Date(ahora - VENTANA_MS).toISOString())
      .order("registrado_en", { ascending: true })
      .limit(1000);
    const lecturas = (filas ?? []).map((f) => ({ t: Date.parse(f.registrado_en), temp: Number(f.temperatura_c) }));

    // Episodios que siguen ocurriendo según las reglas
    const episodios = detectarAlarmas(equipo, lecturas, ahora);
    const abiertosAhora = new Map(
      episodios.filter((e) => e.fin === null).map((e) => [e.tipo, e]),
    );

    // Alarmas abiertas en la base
    const { data: abiertasDB } = await supabase
      .from("alarmas").select("*").eq("equipo_id", eq.id).is("fin", null);

    // 1. Cerrar las que ya no ocurren
    for (const a of abiertasDB ?? []) {
      if (!abiertosAhora.has(a.tipo)) {
        const cerrado = episodios.find((e) => e.tipo === a.tipo && e.fin !== null && e.inicio >= Date.parse(a.inicio) - 60_000);
        await supabase.from("alarmas")
          .update({ fin: new Date(cerrado?.fin ?? ahora).toISOString(), estado: "resuelta" })
          .eq("id", a.id);
        resumen.cerradas++;
      }
    }

    // 2. Abrir las nuevas (el índice único impide duplicar una alarma abierta)
    for (const [tipo, ep] of abiertosAhora) {
      const existe = (abiertasDB ?? []).some((a) => a.tipo === tipo);
      if (existe) {
        if (ep.valorMax !== null) {
          await supabase.from("alarmas").update({ valor_max: ep.valorMax }).eq("equipo_id", eq.id).eq("tipo", tipo).is("fin", null);
        }
        continue;
      }
      await supabase.from("alarmas").insert({
        equipo_id: eq.id,
        tipo,
        // Sin lecturas en la ventana: el silencio empezó con el último dato conocido
        inicio: new Date(ep.inicio ?? (eq.ultimo_dato_en ? Date.parse(eq.ultimo_dato_en) : ahora)).toISOString(),
        valor_max: ep.valorMax,
        estado: "activa",
      });
      resumen.abiertas++;
    }
  }

  // 3. Escalera de avisos para alarmas activas (no revisadas): ver docs/notificaciones.md
  //    await escalarAvisos(supabase, ahora);

  return new Response(JSON.stringify(resumen), { headers: { "Content-Type": "application/json" } });
});
