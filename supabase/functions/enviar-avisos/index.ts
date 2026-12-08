// =========================================================
// Refrigeración RZ — Edge Function "enviar-avisos"
// Envía la notificación push al teléfono del cliente cuando una alarma
// se abre o se resuelve. La llama la base de datos (trigger avisar_alarma,
// supabase/schema.sql sección 8) con un secreto compartido.
//
// Cómo crearla SIN instalar nada (paso A7 de docs/nube-paso-a-paso.md):
//   Supabase → Edge Functions → Deploy a new function → Via Editor
//   nombre: enviar-avisos · pegar este archivo · Deploy
//   Desactivar "Verify JWT" (se usa el secreto propio).
// Secretos (Edge Functions → Secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY   → npm.cmd run claves-push
//   VAPID_SUBJECT                          → mailto:su-correo@ejemplo.com
//   AVISOS_SECRETO                         → el mismo de la tabla avisos_config
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase solo.
// =========================================================

import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const SECRETO = Deno.env.get("AVISOS_SECRETO") ?? "";

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:avisos@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

const json = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { "Content-Type": "application/json" } });

// Formato de Costa Rica: coma decimal, signo menos tipográfico, hora de 12 h
const temp = (v: number | null) =>
  v === null || v === undefined ? "" : (v < 0 ? "−" : "") + Math.abs(Number(v)).toFixed(1).replace(".", ",") + " °C";
const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-CR", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "America/Costa_Rica" });

Deno.serve(async (req) => {
  if (!SECRETO || req.headers.get("authorization") !== `Bearer ${SECRETO}`) return json({ error: "No autorizado" }, 401);

  const { alarma_id, evento } = await req.json().catch(() => ({}));
  if (!alarma_id) return json({ error: "Falta alarma_id" }, 400);

  // La alarma, su equipo y su comercio
  const { data: alarma, error } = await supabase
    .from("alarmas")
    .select("id, tipo, inicio, fin, valor_max, equipo:equipos(id, nombre, umbral_alarma, comercio_id, comercio:comercios(nombre))")
    .eq("id", alarma_id)
    .single();
  if (error || !alarma) return json({ error: "Alarma no encontrada" }, 404);
  // deno-lint-ignore no-explicit-any
  const equipo = alarma.equipo as any;

  // Texto de la notificación
  let titulo: string, cuerpo: string;
  if (evento === "resuelta") {
    titulo = `✅ ${equipo.nombre}: volvió a la normalidad`;
    cuerpo = `${equipo.comercio.nombre} · la alarma de ${alarma.tipo === "sin_datos" ? "sin datos" : "temperatura alta"} se resolvió a las ${hora(alarma.fin ?? new Date().toISOString())}.`;
  } else if (alarma.tipo === "sin_datos") {
    titulo = `📡 ${equipo.nombre}: sin datos`;
    cuerpo = `El sensor dejó de reportar desde las ${hora(alarma.inicio)}. Posible corte de luz o de internet. ${equipo.comercio.nombre}.`;
  } else {
    titulo = `🚨 ${equipo.nombre}: temperatura alta`;
    cuerpo = `Llegó a ${temp(alarma.valor_max)} (alarma sobre ${temp(equipo.umbral_alarma)}) desde las ${hora(alarma.inicio)}. ${equipo.comercio.nombre}.`;
  }
  // La hora ya termina en punto ("p. m."): evitar "p. m.."
  cuerpo = cuerpo.replace(/\.\./g, ".");
  const carga = JSON.stringify({
    title: titulo,
    body: cuerpo,
    tag: `alarma-${alarma.id}`,
    url: `equipo.html?id=${equipo.id}`,
    urgente: evento !== "resuelta",
  });

  // Teléfonos de todas las personas de ese comercio
  const { data: usuarios } = await supabase.from("usuarios_comercio").select("user_id").eq("comercio_id", equipo.comercio_id);
  const ids = (usuarios ?? []).map((u) => u.user_id);
  if (!ids.length) return json({ enviados: 0, motivo: "comercio sin usuarios" });
  const { data: subs } = await supabase.from("suscripciones_push").select("endpoint, p256dh, auth").in("user_id", ids);

  let enviados = 0;
  const vencidas: string[] = [];
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        carga,
        { TTL: 3600, urgency: evento === "resuelta" ? "normal" : "high" },
      );
      enviados++;
    } catch (e) {
      // 404/410: el teléfono desinstaló la app o revocó el permiso → borrar
      // deno-lint-ignore no-explicit-any
      const codigo = (e as any)?.statusCode;
      if (codigo === 404 || codigo === 410) vencidas.push(s.endpoint);
      else console.error("Push falló", codigo, (e as Error).message);
    }
  }));
  if (vencidas.length) await supabase.from("suscripciones_push").delete().in("endpoint", vencidas);

  return json({ enviados, vencidas: vencidas.length, total: subs?.length ?? 0 });
});
