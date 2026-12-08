/* =========================================================
   Refrigeración RZ — Proveedor de datos con SUPABASE
   Misma interfaz que demo-data.js (ver data.js).

   Seguridad: usa solo la anon key. Lo que cada usuario puede ver lo
   decide Row Level Security en la base (supabase/schema.sql).
   Las alarmas las crea el servidor (Edge Function evaluar-alarmas,
   programada con pg_cron); el navegador solo las lee y las reconoce.

   ESTADO: preparado, pero no probado contra un proyecto real.
   ========================================================= */

import { resumenDiario } from "./stats.js";
import { claveDiaCR, inicioDiaCR } from "./format.js";

// Versión fija de supabase-js (ESM desde jsDelivr)
const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";
const PAGINA = 1000;        // PostgREST devuelve hasta 1000 filas por consulta
const DIA = 24 * 60 * 60 * 1000;
const RETENCION_DIAS = 30;  // lecturas crudas disponibles

const iso = (ms) => new Date(ms).toISOString();

function mapAlarma(f) {
  return {
    id: f.id,
    equipo_id: f.equipo_id,
    tipo: f.tipo,
    inicio: Date.parse(f.inicio),
    fin: f.fin ? Date.parse(f.fin) : null,
    valorMax: f.valor_max === null ? null : Number(f.valor_max),
    estado: f.estado,
    // Se muestra el correo, nunca el ID interno del usuario
    revisada_por: f.revisada_por_correo || "un usuario del portal",
    revisada_en: f.revisada_en ? Date.parse(f.revisada_en) : null
  };
}

function mapEquipo(f) {
  return {
    ...f,
    umbral_alarma: Number(f.umbral_alarma),
    meta: Number(f.meta),
    min_persistencia: Number(f.min_persistencia),
    min_sin_datos: Number(f.min_sin_datos),
    presentacion_hasta: f.presentacion_hasta ? Date.parse(f.presentacion_hasta) : null
  };
}

function mensajeError(error) {
  const codigo = error.code || "";
  if (/invalid login credentials/i.test(error.message)) return "Correo o contraseña incorrectos.";
  if (/email not confirmed/i.test(error.message)) return "Tu cuenta todavía no está confirmada. Revisa tu correo.";
  if (codigo === "same_password" || /different from the old/i.test(error.message))
    return "La contraseña nueva debe ser distinta de la anterior.";
  if (codigo === "weak_password" || /password should/i.test(error.message))
    return "La contraseña es muy débil. Use al menos 8 caracteres, con letras y números.";
  if (codigo === "otp_expired" || /expired|invalid/i.test(error.message))
    return "El enlace venció o ya se usó. Pida uno nuevo.";
  if (codigo === "over_email_send_rate_limit" || /rate limit|security purposes/i.test(error.message))
    return "Ya enviamos un correo hace poco. Espere un minuto e intente de nuevo.";
  return "No pudimos completar la operación. Intenta de nuevo en un momento.";
}

export async function crearProveedorSupabase(config) {
  const { createClient } = await import(SUPABASE_JS);
  const sb = createClient(config.supabaseUrl, config.supabaseAnonKey);

  async function verificar(respuesta) {
    if (respuesta.error) {
      console.error(respuesta.error);
      throw new Error(mensajeError(respuesta.error));
    }
    return respuesta.data;
  }

  /* ---------- Administrador de RZ (ficha D-007) ----------
     Ve todos los comercios; trabaja con UNO a la vez, el que elige en la
     lista de arriba (se recuerda en este navegador). */
  const CLAVE_CLIENTE = "rz-cliente-admin";
  let adminPromesa = null;
  let comercioPromesa = null;
  let idsEquipos = null; // equipos del cliente elegido (solo administrador)

  function esAdmin() {
    if (!adminPromesa) {
      adminPromesa = sb.rpc("es_admin_rz")
        .then(({ data, error }) => !error && data === true)
        .catch(() => false);
    }
    return adminPromesa;
  }

  function leerCliente() {
    try { return localStorage.getItem(CLAVE_CLIENTE); } catch { return null; }
  }

  return {
    modo: "supabase",

    async getSession() {
      const { data } = await sb.auth.getSession();
      const s = data.session;
      return s ? { email: s.user.email, userId: s.user.id, demo: false } : null;
    },

    async signIn(email, password) {
      await verificar(await sb.auth.signInWithPassword({ email, password }));
      return this.getSession();
    },

    async signInDemo() {
      throw new Error("El demo no está disponible en este modo.");
    },

    async signOut() {
      await sb.auth.signOut();
    },

    async resetPassword(email) {
      await verificar(await sb.auth.resetPasswordForEmail(email, {
        redirectTo: new URL("crear-contrasena.html", location.href).href
      }));
      return { demo: false };
    },

    /** Valida el enlace de los correos de activación o recuperación (?token_hash=…&type=…). */
    async verificarEnlace(tokenHash, tipo) {
      await verificar(await sb.auth.verifyOtp({ token_hash: tokenHash, type: tipo }));
      return this.getSession();
    },

    /** Cambia la contraseña del usuario con sesión iniciada. */
    async updatePassword(nueva) {
      await verificar(await sb.auth.updateUser({ password: nueva }));
    },

    esAdministrador() {
      return esAdmin();
    },

    /** Administrador: elegir con qué cliente trabajar (la página se recarga después). */
    elegirCliente(comercioId) {
      try { localStorage.setItem(CLAVE_CLIENTE, comercioId); } catch { /* sin almacenamiento */ }
      comercioPromesa = null;
      idsEquipos = null;
    },

    async getComercio() {
      if (!comercioPromesa) {
        comercioPromesa = this.leerComercio().catch((e) => { comercioPromesa = null; throw e; });
      }
      return comercioPromesa;
    },

    async leerComercio() {
      if (await esAdmin()) {
        const comercios = await verificar(await sb.from("comercios")
          .select("id, nombre, tipo, provincia, telefono_contacto, representante, direccion").order("nombre"));
        if (!comercios.length) throw new Error("Todavía no hay clientes registrados.");
        const elegido = comercios.find((c) => c.id === leerCliente()) || comercios[0];
        return { ...elegido, rol: "admin", admin: true, comercios };
      }
      const sesion = await this.getSession();
      // Un usuario normalmente pertenece a un comercio; si tiene varios, se usa el primero.
      const fila = await verificar(await sb
        .from("usuarios_comercio")
        .select("rol, comercio:comercios(id, nombre, tipo, provincia, telefono_contacto)")
        .eq("user_id", sesion.userId)
        .limit(1)
        .maybeSingle());
      if (!fila) throw new Error("Tu usuario no tiene un comercio asignado. Escríbenos por WhatsApp.");
      return { ...fila.comercio, rol: fila.rol };
    },

    async listEquipos() {
      let consulta = sb.from("equipos").select("*").eq("activo", true).order("nombre");
      const admin = await esAdmin();
      if (admin) consulta = consulta.eq("comercio_id", (await this.getComercio()).id);
      const [filas, pausas] = await Promise.all([
        verificar(await consulta),
        // Períodos apagados: los abiertos y los de los últimos 30 días
        verificar(await sb.from("pausas").select("equipo_id, inicio, fin, motivo")
          .or("fin.is.null,fin.gte." + iso(Date.now() - RETENCION_DIAS * DIA)).order("inicio"))
      ]);
      if (admin) idsEquipos = new Set(filas.map((f) => f.id));
      return filas.map((f) => ({
        ...mapEquipo(f),
        pausas: pausas.filter((p) => p.equipo_id === f.id).map((p) => ({
          inicio: Date.parse(p.inicio), fin: p.fin ? Date.parse(p.fin) : null, motivo: p.motivo
        }))
      }));
    },

    async getLecturas(equipoId, desde, hasta = Date.now()) {
      const filas = [];
      for (let desdeFila = 0; ; desdeFila += PAGINA) {
        const pagina = await verificar(await sb
          .from("lecturas")
          .select("registrado_en, temperatura_c")
          .eq("equipo_id", equipoId)
          .gte("registrado_en", iso(desde))
          .lte("registrado_en", iso(hasta))
          .order("registrado_en", { ascending: true })
          .range(desdeFila, desdeFila + PAGINA - 1));
        filas.push(...pagina);
        if (pagina.length < PAGINA) break;
      }
      return filas.map((f) => ({ t: Date.parse(f.registrado_en), temp: Number(f.temperatura_c) }));
    },

    async listAlarmas({ equipoId = null, estados = null, desde = null } = {}) {
      let q = sb.from("alarmas").select("*").order("inicio", { ascending: false });
      if (equipoId) q = q.eq("equipo_id", equipoId);
      else if (await esAdmin()) {
        // Administrador: solo las alarmas del cliente elegido
        if (!idsEquipos) await this.listEquipos();
        if (!idsEquipos.size) return [];
        q = q.in("equipo_id", [...idsEquipos]);
      }
      if (estados) q = q.in("estado", estados);
      if (desde) q = q.or("fin.is.null,inicio.gte." + iso(desde));
      return (await verificar(await q)).map(mapAlarma);
    },

    async reconocerAlarma(alarmaId) {
      // Función SQL security definer: solo cambia el estado de una alarma
      // activa de un equipo del propio comercio.
      await verificar(await sb.rpc("reconocer_alarma", { p_alarma_id: alarmaId }));
    },

    async getBitacora(equipoId, desde, hasta = Date.now()) {
      const equipo = mapEquipo(await verificar(await sb.from("equipos").select("*").eq("id", equipoId).single()));
      const limiteCrudas = inicioDiaCR(Date.now() - RETENCION_DIAS * DIA);
      const filas = [];

      // Días anteriores a la retención: resumen guardado en bitacora_diaria
      if (desde < limiteCrudas) {
        const guardadas = await verificar(await sb
          .from("bitacora_diaria").select("*")
          .eq("equipo_id", equipoId)
          .gte("fecha", claveDiaCR(desde))
          .lt("fecha", claveDiaCR(limiteCrudas))
          .order("fecha"));
        filas.push(...guardadas.map((f) => ({
          fecha: f.fecha,
          inicio: inicioDiaCR(Date.parse(f.fecha + "T12:00:00-06:00")),
          n: f.n_lecturas,
          min: f.temp_min === null ? null : Number(f.temp_min),
          max: f.temp_max === null ? null : Number(f.temp_max),
          prom: f.temp_prom === null ? null : Number(f.temp_prom),
          referencias: [
            { etiqueta: "7:00", temp: f.lectura_0700 === null ? null : Number(f.lectura_0700) },
            { etiqueta: "12:00", temp: f.lectura_1200 === null ? null : Number(f.lectura_1200) },
            { etiqueta: "17:00", temp: f.lectura_1700 === null ? null : Number(f.lectura_1700) }
          ],
          minutosFuera: f.minutos_fuera,
          alarmas: [],
          observaciones: f.observaciones
        })));
      }

      // Días recientes: se calculan con las lecturas crudas
      const desdeCrudas = Math.max(desde, limiteCrudas);
      const lecturas = await this.getLecturas(equipoId, desdeCrudas, hasta);
      const alarmas = await this.listAlarmas({ equipoId, desde: desdeCrudas });
      filas.push(...resumenDiario(lecturas, equipo, alarmas, desdeCrudas, hasta));
      return filas;
    },

    /* Configuración de equipos (configuracion.html). Los mensajes de error
       vienen de la base de datos y ya están escritos para el usuario. */
    /* Apagar / encender el monitoreo de un equipo (con la contraseña de técnico) */
    async pausarEquipo(clave, equipoId, motivo) {
      const { data, error } = await sb.rpc("pausar_equipo", { p_clave: clave, p_equipo_id: equipoId, p_motivo: motivo });
      if (error) throw new Error(error.message);
      if (!data || data.ok !== true) throw new Error((data && data.error) || "No se pudo apagar.");
    },

    async reanudarEquipo(clave, equipoId) {
      const { data, error } = await sb.rpc("reanudar_equipo", { p_clave: clave, p_equipo_id: equipoId });
      if (error) throw new Error(error.message);
      if (!data || data.ok !== true) throw new Error((data && data.error) || "No se pudo encender.");
    },

    async verificarClaveAdmin(clave) {
      const { data, error } = await sb.rpc("verificar_clave_admin", { p_clave: clave });
      if (error) throw new Error(error.message);
      return data === true;
    },

    async guardarEquipo(clave, { id, nombre, meta, umbral_alarma, min_persistencia, min_sin_datos }) {
      const { data, error } = await sb.rpc("guardar_equipo", {
        p_clave: clave, p_equipo_id: id, p_nombre: nombre, p_meta: meta, p_umbral: umbral_alarma,
        p_min_persistencia: min_persistencia, p_min_sin_datos: min_sin_datos
      });
      if (error) throw new Error(error.message);
      if (!data || data.ok !== true) throw new Error((data && data.error) || "No se pudo guardar.");
    },

    /** Registrar cliente nuevo (ficha D-005): función "registrar-cliente" de Supabase. */
    async registrarCliente(clave, cliente) {
      const { data, error } = await sb.functions.invoke("registrar-cliente", { body: { clave, ...cliente } });
      if (error) {
        console.error(error);
        throw new Error("No pudimos conectar con el registro de clientes. Revise que la función «registrar-cliente» esté publicada en Supabase.");
      }
      if (!data || data.ok !== true) throw new Error((data && data.error) || "No se pudo registrar el cliente.");
      return data;
    },

    /* Avisos push: guarda o borra la suscripción de ESTE dispositivo */
    async guardarSuscripcion({ endpoint, p256dh, auth, dispositivo }) {
      await verificar(await sb.rpc("guardar_suscripcion", {
        p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_dispositivo: dispositivo
      }));
    },

    async borrarSuscripcion(endpoint) {
      await verificar(await sb.rpc("borrar_suscripcion", { p_endpoint: endpoint }));
    },

    subscribe({ onLectura, onAlarma } = {}) {
      const canal = sb.channel("rz-portal")
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "lecturas" }, (p) => {
          if (idsEquipos && !idsEquipos.has(p.new.equipo_id)) return; // otro cliente (administrador)
          if (onLectura) onLectura({ equipo_id: p.new.equipo_id, t: Date.parse(p.new.registrado_en), temp: Number(p.new.temperatura_c) });
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "alarmas" }, () => {
          if (onAlarma) onAlarma();
        })
        .subscribe();

      // El silencio no genera eventos: se refresca la vista cada minuto para
      // que "Sin datos" y "hace X min" se actualicen aunque no llegue nada.
      const temporizador = setInterval(() => { if (onLectura) onLectura(null); }, 60 * 1000);

      return () => {
        clearInterval(temporizador);
        sb.removeChannel(canal);
      };
    }
  };
}
