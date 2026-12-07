-- =========================================================
-- Refrigeración RZ — Esquema del portal de monitoreo (Supabase / Postgres)
--
-- Cómo usarlo: Supabase Dashboard → SQL Editor → pegar y ejecutar (paso 1).
-- Después: datos-puriscalena.sql (paso 2). Guía: docs/nube-paso-a-paso.md
-- Es idempotente en lo posible (if not exists / or replace): se puede
-- volver a ejecutar completo sin perder datos.
--
-- Piezas principales (todo en SQL salvo los avisos push):
--   - ingesta(...)          recibe lecturas por HTTP (POST /rest/v1/rpc/ingesta)
--   - evaluar_alarmas()     abre y cierra alarmas (pg_cron, cada minuto)
--   - simular_sensores()    respaldo en la nube si el simulador visual está cerrado
--   - simulador_latido()    el simulador visual avisa que sigue abierto
--   - avisar_alarma()       llama a la función enviar-avisos (notificaciones)
-- Zona horaria del negocio: America/Costa_Rica (UTC−6, sin horario de verano).
-- =========================================================

-- ---------- Extensiones ----------
-- pg_cron y pg_net también se pueden activar en Dashboard → Database → Extensions.
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;


-- =========================================================
-- 1. TABLAS
-- =========================================================

-- Comercios clientes (carnicería, minisúper, panadería...)
create table if not exists public.comercios (
  id                 uuid primary key default gen_random_uuid(),
  nombre             text not null,
  tipo               text,
  provincia          text check (provincia in ('San José', 'Cartago', 'Heredia')),
  telefono_contacto  text,
  creado_en          timestamptz not null default now()
);
-- Datos del registro de clientes (ficha D-005). Los llena la función "registrar-cliente".
alter table public.comercios add column if not exists representante text;
alter table public.comercios add column if not exists direccion     text;

-- Qué usuarios (Supabase Auth) pertenecen a qué comercio
create table if not exists public.usuarios_comercio (
  user_id      uuid not null references auth.users (id) on delete cascade,
  comercio_id  uuid not null references public.comercios (id) on delete cascade,
  rol          text not null check (rol in ('dueño', 'encargado')),
  primary key (user_id, comercio_id)
);

-- Perfiles precargados (Decreto 29588-MAG-S y Guía SENASA DIPOA-PG-002-IN-001).
-- Deben coincidir con PERFILES de js/portal/rules.js.
create table if not exists public.perfiles_temperatura (
  codigo         text primary key,
  nombre         text not null,
  tipo           text not null check (tipo in ('refrigeracion', 'congelacion')),
  umbral_alarma  numeric(4,1) not null,
  meta           numeric(4,1) not null
);

insert into public.perfiles_temperatura (codigo, nombre, tipo, umbral_alarma, meta) values
  ('res-cerdo', 'Res, cerdo, vísceras y embutidos', 'refrigeracion',   7.0,   5.0),
  ('camara',    'Cámara fría de establecimiento',   'refrigeracion',   7.0,   5.0),
  ('pollo',     'Pollo',                            'refrigeracion',   7.0,   4.4),
  ('pescado',   'Pescado',                          'refrigeracion',   7.0,   4.0),
  ('congelado', 'Congelación',                      'congelacion',   -12.0, -18.0)
on conflict (codigo) do update
  set nombre = excluded.nombre, tipo = excluded.tipo,
      umbral_alarma = excluded.umbral_alarma, meta = excluded.meta;

-- Equipos monitoreados. Umbral y meta se copian del perfil y se pueden ajustar.
create table if not exists public.equipos (
  id                uuid primary key default gen_random_uuid(),
  comercio_id       uuid not null references public.comercios (id) on delete cascade,
  nombre            text not null,
  tipo              text not null check (tipo in ('refrigeracion', 'congelacion')),
  perfil            text references public.perfiles_temperatura (codigo),
  umbral_alarma     numeric(4,1) not null,
  meta              numeric(4,1) not null,
  min_persistencia  int not null default 15 check (min_persistencia between 5 and 240),
  min_sin_datos     int not null default 15 check (min_sin_datos between 10 and 240),
  device_id         text unique,
  activo            boolean not null default true,
  ultimo_dato_en    timestamptz,
  creado_en         timestamptz not null default now(),
  constraint meta_menor_que_umbral check (meta < umbral_alarma)
);
create index if not exists equipos_comercio_idx on public.equipos (comercio_id);
-- Modo presentación: mientras esté en el futuro, las alarmas usan 1 min en vez
-- de 15 (lo activa el simulador visual). Mismas reglas que rules.js → reglasVigentes.
alter table public.equipos add column if not exists presentacion_hasta timestamptz;

-- Nodos ESP32. El token se guarda como hash SHA-256 (hex), nunca en claro.
-- Ningún usuario del portal puede leer esta tabla (RLS sin políticas).
create table if not exists public.dispositivos (
  device_id        text primary key,
  equipo_id        uuid unique references public.equipos (id) on delete set null,
  token_hash       text not null,
  firmware         text,
  activo           boolean not null default true,
  ultimo_contacto  timestamptz,
  creado_en        timestamptz not null default now()
);

-- Lecturas crudas (se conservan 30 días).
-- registrado_en: hora de la medición en el nodo; recibido_en: hora de llegada.
-- La restricción única evita duplicados cuando el nodo reenvía lecturas acumuladas;
-- su índice (equipo_id, registrado_en) también sirve para las consultas por rango.
create table if not exists public.lecturas (
  id             bigint generated always as identity primary key,
  equipo_id      uuid not null references public.equipos (id) on delete cascade,
  temperatura_c  numeric(5,2) not null check (temperatura_c between -50 and 60),
  registrado_en  timestamptz not null,
  recibido_en    timestamptz not null default now(),
  constraint lecturas_unica unique (equipo_id, registrado_en)
);

-- Alarmas. Las crea y cierra el servidor (Edge Function evaluar-alarmas).
create table if not exists public.alarmas (
  id               uuid primary key default gen_random_uuid(),
  equipo_id        uuid not null references public.equipos (id) on delete cascade,
  tipo             text not null check (tipo in ('temperatura_alta', 'sin_datos')),
  inicio           timestamptz not null,
  fin              timestamptz,
  estado           text not null default 'activa' check (estado in ('activa', 'reconocida', 'resuelta')),
  valor_max        numeric(5,2),
  revisada_por     uuid references auth.users (id),
  revisada_en      timestamptz,
  -- Escalera de avisos (docs/notificaciones.md)
  nivel_aviso      int not null default 0,
  ultimo_aviso_en  timestamptz,
  creado_en        timestamptz not null default now(),
  constraint fin_coherente check (fin is null or fin >= inicio)
);
-- Solo puede haber UNA alarma abierta por equipo y tipo
create unique index if not exists alarmas_una_abierta on public.alarmas (equipo_id, tipo) where fin is null;
create index if not exists alarmas_equipo_inicio_idx on public.alarmas (equipo_id, inicio desc);

-- Períodos en que un equipo estuvo APAGADO (mantenimiento o falla), con su motivo.
-- Mientras está apagado no se guardan lecturas ni hay alarmas; el faltante
-- de datos queda justificado en el portal, la bitácora y los reportes PDF.
create table if not exists public.pausas (
  id           uuid primary key default gen_random_uuid(),
  equipo_id    uuid not null references public.equipos (id) on delete cascade,
  inicio       timestamptz not null default now(),
  fin          timestamptz,
  motivo       text not null check (length(btrim(motivo)) between 3 and 200),
  apagado_por  uuid references auth.users (id),
  constraint pausa_fin_coherente check (fin is null or fin >= inicio)
);
-- Solo puede haber UN período abierto por equipo
create unique index if not exists pausas_una_abierta on public.pausas (equipo_id) where fin is null;
create index if not exists pausas_equipo_inicio_idx on public.pausas (equipo_id, inicio desc);

-- Resumen diario para la bitácora: se conserva más tiempo que las lecturas crudas.
create table if not exists public.bitacora_diaria (
  equipo_id      uuid not null references public.equipos (id) on delete cascade,
  fecha          date not null,          -- día en hora de Costa Rica
  temp_min       numeric(5,2),
  temp_max       numeric(5,2),
  temp_prom      numeric(5,2),
  lectura_0700   numeric(5,2),
  lectura_1200   numeric(5,2),
  lectura_1700   numeric(5,2),
  minutos_fuera  int,
  n_lecturas     int not null default 0,
  observaciones  text,
  primary key (equipo_id, fecha)
);


-- =========================================================
-- 2. SEGURIDAD: Row Level Security
-- Cada usuario ve SOLO los datos de su propio comercio.
-- El navegador usa la anon key; nunca la service_role.
-- =========================================================

-- Administradores de Refrigeración RZ (ficha D-007): ven TODOS los comercios
-- con su propia cuenta, sin conocer la contraseña de ningún cliente.
-- Para dar acceso (en el SQL Editor, cuando la cuenta ya existe):
--   insert into admins_rz (user_id) select id from auth.users
--   where email = 'monitoreo@refrigeracionrz.com' on conflict do nothing;
-- Para quitarlo: delete from admins_rz where user_id = (select id from auth.users where email = '...');
create table if not exists public.admins_rz (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  creado_en timestamptz not null default now()
);
alter table public.admins_rz enable row level security;  -- sin políticas: privada

create or replace function public.es_admin_rz()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from admins_rz where user_id = auth.uid());
$$;
revoke execute on function public.es_admin_rz() from public, anon;
grant execute on function public.es_admin_rz() to authenticated;

create or replace function public.es_miembro(p_comercio_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.es_admin_rz() or exists (
    select 1 from usuarios_comercio
    where comercio_id = p_comercio_id and user_id = auth.uid()
  );
$$;

create or replace function public.puede_ver_equipo(p_equipo_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.es_admin_rz() or exists (
    select 1 from equipos e
    join usuarios_comercio u on u.comercio_id = e.comercio_id
    where e.id = p_equipo_id and u.user_id = auth.uid()
  );
$$;

alter table public.comercios            enable row level security;
alter table public.usuarios_comercio    enable row level security;
alter table public.perfiles_temperatura enable row level security;
alter table public.equipos              enable row level security;
alter table public.dispositivos         enable row level security;  -- sin políticas: inaccesible para clientes
alter table public.lecturas             enable row level security;
alter table public.alarmas              enable row level security;
alter table public.bitacora_diaria      enable row level security;
alter table public.pausas               enable row level security;

-- Permisos de lectura para quien inició sesión. Los proyectos nuevos de
-- Supabase ya no los dan solos. Qué filas ve cada usuario lo deciden las
-- políticas de abajo (RLS). "anon" (sin sesión) no recibe ningún permiso.
grant usage on schema public to authenticated;
grant select on public.comercios, public.usuarios_comercio, public.perfiles_temperatura,
                public.equipos, public.lecturas, public.alarmas, public.bitacora_diaria,
                public.pausas
  to authenticated;
-- Las funciones del servidor (enviar-avisos) usan "service_role": también necesita permisos
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;

-- Solo lectura para usuarios autenticados. Los INSERT/UPDATE los hace el
-- servidor con service_role (que ignora RLS) o funciones security definer.
drop policy if exists comercios_leer on public.comercios;
create policy comercios_leer on public.comercios
  for select to authenticated using (public.es_miembro(id));

drop policy if exists usuarios_comercio_leer on public.usuarios_comercio;
create policy usuarios_comercio_leer on public.usuarios_comercio
  for select to authenticated using (user_id = auth.uid());

drop policy if exists perfiles_leer on public.perfiles_temperatura;
create policy perfiles_leer on public.perfiles_temperatura
  for select to authenticated using (true);

drop policy if exists equipos_leer on public.equipos;
create policy equipos_leer on public.equipos
  for select to authenticated using (public.es_miembro(comercio_id));

drop policy if exists lecturas_leer on public.lecturas;
create policy lecturas_leer on public.lecturas
  for select to authenticated using (public.puede_ver_equipo(equipo_id));

drop policy if exists alarmas_leer on public.alarmas;
create policy alarmas_leer on public.alarmas
  for select to authenticated using (public.puede_ver_equipo(equipo_id));

drop policy if exists pausas_leer on public.pausas;
create policy pausas_leer on public.pausas
  for select to authenticated using (public.puede_ver_equipo(equipo_id));

drop policy if exists bitacora_leer on public.bitacora_diaria;
create policy bitacora_leer on public.bitacora_diaria
  for select to authenticated using (public.puede_ver_equipo(equipo_id));

-- "Marcar como revisada": la única escritura que hace el cliente.
-- Solo pasa una alarma ACTIVA de un equipo propio a 'reconocida'.
create or replace function public.reconocer_alarma(p_alarma_id uuid)
returns public.alarmas
language plpgsql security definer set search_path = public
as $$
declare
  v_alarma alarmas;
begin
  update alarmas
     set estado = 'reconocida', revisada_por = auth.uid(), revisada_en = now()
   where id = p_alarma_id
     and estado = 'activa'
     and puede_ver_equipo(equipo_id)
  returning * into v_alarma;

  if v_alarma.id is null then
    raise exception 'La alarma no existe, ya fue revisada o no pertenece a tu comercio.';
  end if;
  return v_alarma;
end;
$$;

revoke all on function public.reconocer_alarma(uuid) from public, anon;
grant execute on function public.reconocer_alarma(uuid) to authenticated;


-- =========================================================
-- 3. TIEMPO REAL
-- Realtime respeta RLS: cada cliente solo recibe sus filas.
-- =========================================================
do $$
begin
  alter publication supabase_realtime add table public.lecturas;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.alarmas;
exception when duplicate_object then null;
end $$;


-- =========================================================
-- 4. BITÁCORA DIARIA Y RETENCIÓN
-- =========================================================

-- Lectura más cercana a una hora dada (±10 min), para la bitácora
create or replace function public.lectura_cercana(p_equipo_id uuid, p_hora timestamptz)
returns numeric
language sql stable set search_path = public
as $$
  select temperatura_c from lecturas
   where equipo_id = p_equipo_id
     and registrado_en between p_hora - interval '10 minutes' and p_hora + interval '10 minutes'
   order by abs(extract(epoch from registrado_en - p_hora))
   limit 1;
$$;

-- Guarda el resumen de un día (por defecto, ayer en hora de Costa Rica).
-- minutos_fuera supone lecturas cada 5 minutos.
create or replace function public.cerrar_bitacora(
  p_fecha date default ((now() at time zone 'America/Costa_Rica')::date - 1)
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_desde timestamptz := (p_fecha::timestamp at time zone 'America/Costa_Rica');
  v_hasta timestamptz := ((p_fecha + 1)::timestamp at time zone 'America/Costa_Rica');
begin
  insert into bitacora_diaria (equipo_id, fecha, temp_min, temp_max, temp_prom,
                               lectura_0700, lectura_1200, lectura_1700,
                               minutos_fuera, n_lecturas, observaciones)
  select e.id, p_fecha,
         min(l.temperatura_c), max(l.temperatura_c), round(avg(l.temperatura_c), 2),
         lectura_cercana(e.id, v_desde + interval '7 hours'),
         lectura_cercana(e.id, v_desde + interval '12 hours'),
         lectura_cercana(e.id, v_desde + interval '17 hours'),
         count(l.id) filter (where l.temperatura_c > e.umbral_alarma) * 5,
         count(l.id),
         concat_ws('; ',
           (select string_agg(
                     'Fuera de servicio ' || to_char(greatest(p.inicio, v_desde) at time zone 'America/Costa_Rica', 'FMHH12:MI AM')
                     || '-' || coalesce(to_char(least(p.fin, v_hasta) at time zone 'America/Costa_Rica', 'FMHH12:MI AM'), 'en curso')
                     || ': ' || p.motivo, '; ' order by p.inicio)
              from pausas p
             where p.equipo_id = e.id and p.inicio < v_hasta and (p.fin is null or p.fin > v_desde)),
           (select string_agg(
                     case a.tipo when 'temperatura_alta' then 'Temperatura alta' else 'Sin datos' end
                     || ' ' || to_char(a.inicio at time zone 'America/Costa_Rica', 'FMHH12:MI AM'),
                     '; ' order by a.inicio)
              from alarmas a
             where a.equipo_id = e.id and a.inicio >= v_desde and a.inicio < v_hasta))
    from equipos e
    left join lecturas l
      on l.equipo_id = e.id and l.registrado_en >= v_desde and l.registrado_en < v_hasta
   where e.activo
   group by e.id
  on conflict (equipo_id, fecha) do update set
    temp_min = excluded.temp_min, temp_max = excluded.temp_max, temp_prom = excluded.temp_prom,
    lectura_0700 = excluded.lectura_0700, lectura_1200 = excluded.lectura_1200,
    lectura_1700 = excluded.lectura_1700, minutos_fuera = excluded.minutos_fuera,
    n_lecturas = excluded.n_lecturas, observaciones = excluded.observaciones;
end;
$$;



-- Estas funciones son internas: nadie las llama desde el navegador
revoke execute on function public.cerrar_bitacora(date) from public, anon, authenticated;
revoke execute on function public.lectura_cercana(uuid, timestamptz) from public, anon, authenticated;


-- =========================================================
-- 5. INGESTA: la "puerta" por donde entran las lecturas
-- POST https://TU-PROYECTO.supabase.co/rest/v1/rpc/ingesta
--   encabezados: apikey: <clave pública>, X-Device-Token: <token del nodo>
--   cuerpo:      {"device_id":"rz-0001","ts":1794875225,"temperatura_c":-18.4}
--            o:  {"device_id":"rz-0001","lecturas":[{"ts":...,"temperatura_c":...}, ...]}
-- Contrato completo: docs/esp32-api.md. Mismas reglas que servidor/ingesta.js.
-- La usan el ESP32 real, el simulador de la nube y el simulador de la PC.
-- =========================================================

-- Parámetro jsonb SIN nombre: Supabase le pasa el cuerpo completo de la petición
create or replace function public.ingesta(jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  p          jsonb := $1;
  v_headers  jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  -- El token va en el encabezado (ESP32) o en el cuerpo (simulador visual del navegador)
  v_token    text  := coalesce(v_headers ->> 'x-device-token', $1 ->> 'token');
  v_disp     dispositivos;
  v_ahora    timestamptz := now();
  v_lista    jsonb;
  v_item     jsonb;
  v_ts       timestamptz;
  v_temp     numeric;
  v_i        int := -1;
  v_ok       int := 0;
  v_ultima   timestamptz;
  v_rech     jsonb := '[]'::jsonb;
begin
  select * into v_disp from dispositivos where device_id = p ->> 'device_id';

  -- Misma respuesta para "no existe" y "token incorrecto"
  if v_disp.device_id is null or not v_disp.activo or v_disp.equipo_id is null
     or v_token is null or v_disp.token_hash <> encode(digest(v_token, 'sha256'), 'hex') then
    raise sqlstate 'PT401' using message = 'No autorizado.';
  end if;

  -- Equipo apagado (mantenimiento o falla): se responde bien pero NO se guarda nada
  if exists (select 1 from pausas where equipo_id = v_disp.equipo_id and fin is null) then
    update dispositivos set ultimo_contacto = v_ahora where device_id = v_disp.device_id;
    return jsonb_build_object('aceptadas', 0, 'rechazadas', '[]'::jsonb, 'en_pausa', true,
                              'mensaje', 'Equipo apagado: la lectura no se guarda.',
                              'servidor_ts', floor(extract(epoch from v_ahora)));
  end if;

  -- Una lectura suelta o un lote (lecturas acumuladas tras un corte de internet)
  v_lista := case when jsonb_typeof(p -> 'lecturas') = 'array' then p -> 'lecturas'
                  else jsonb_build_array(jsonb_build_object('ts', p -> 'ts', 'temperatura_c', p -> 'temperatura_c')) end;
  if jsonb_array_length(v_lista) = 0 or jsonb_array_length(v_lista) > 288 then
    raise sqlstate 'PT400' using message = 'Envía entre 1 y 288 lecturas.';
  end if;

  for v_item in select value from jsonb_array_elements(v_lista) loop
    v_i := v_i + 1;
    begin
      v_ts := case jsonb_typeof(v_item -> 'ts')
                when 'number' then to_timestamp((v_item ->> 'ts')::double precision)
                when 'string' then (v_item ->> 'ts')::timestamptz
                else v_ahora end;   -- sin ts: hora de llegada
    exception when others then
      v_rech := v_rech || jsonb_build_object('indice', v_i, 'motivo', 'ts inválido');
      continue;
    end;
    begin
      v_temp := (v_item ->> 'temperatura_c')::numeric;
    exception when others then
      v_temp := null;
    end;

    if v_ts > v_ahora + interval '2 minutes' then
      v_rech := v_rech || jsonb_build_object('indice', v_i, 'motivo', 'ts en el futuro');
    elsif v_ts < v_ahora - interval '30 days' then
      v_rech := v_rech || jsonb_build_object('indice', v_i, 'motivo', 'ts demasiado antiguo');
    elsif v_temp is null or v_temp < -50 or v_temp > 60 then
      v_rech := v_rech || jsonb_build_object('indice', v_i, 'motivo', 'temperatura fuera de rango (posible sonda desconectada)');
    else
      -- Reenviar es seguro: la misma lectura (equipo + hora) se ignora
      insert into lecturas (equipo_id, temperatura_c, registrado_en)
      values (v_disp.equipo_id, round(v_temp, 2), v_ts)
      on conflict (equipo_id, registrado_en) do nothing;
      v_ok := v_ok + 1;
      v_ultima := greatest(v_ultima, v_ts);
    end if;
  end loop;

  update dispositivos set ultimo_contacto = v_ahora where device_id = v_disp.device_id;
  if v_ok = 0 then
    raise sqlstate 'PT422' using message = 'Todas las lecturas fueron rechazadas.', detail = v_rech::text;
  end if;

  -- Solo avanza: un lote viejo reenviado no retrocede la hora del último dato
  update equipos set ultimo_dato_en = v_ultima
   where id = v_disp.equipo_id and (ultimo_dato_en is null or ultimo_dato_en < v_ultima);

  -- Modo presentación: alarmas en ~1 min mientras el simulador lo pida (se apaga solo)
  if (p ->> 'presentacion')::boolean is true then
    update equipos set presentacion_hasta = v_ahora + interval '5 minutes' where id = v_disp.equipo_id;
  end if;

  return jsonb_build_object('aceptadas', v_ok, 'rechazadas', v_rech,
                            'servidor_ts', floor(extract(epoch from v_ahora)));
end;
$$;

revoke execute on function public.ingesta(jsonb) from public;
grant execute on function public.ingesta(jsonb) to anon, authenticated;


-- =========================================================
-- 6. EVALUACIÓN DE ALARMAS (corre en el servidor cada minuto)
-- Mismas reglas que js/portal/rules.js:
--   - temperatura_alta: lecturas seguidas sobre el umbral durante
--     min_persistencia (15 min). Se cierra con la primera lectura en rango.
--   - sin_datos: más de min_sin_datos (15 min) sin lecturas.
--     El silencio también avisa. Se cierra cuando vuelve a llegar un dato.
-- Así la alarma existe aunque nadie tenga el portal abierto.
-- =========================================================
create or replace function public.evaluar_alarmas()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  e        record;
  v_ult    record;
  v_inicio timestamptz;
  v_max    numeric;
  v_ref    timestamptz;
begin
  -- Reglas vigentes: en modo presentación, 1 min en vez de min_persistencia / min_sin_datos
  for e in select q.*,
                  case when q.presentacion_hasta > now() then 1 else q.min_persistencia end as persistencia,
                  case when q.presentacion_hasta > now() then 1 else q.min_sin_datos end as sin_datos
             from equipos q where q.activo loop
    -- Equipo apagado: no se evalúa (sus alarmas se cerraron al apagarlo)
    continue when exists (select 1 from pausas where equipo_id = e.id and fin is null);

    select registrado_en as t, temperatura_c as temp into v_ult
      from lecturas where equipo_id = e.id
     order by registrado_en desc limit 1;

    -- 1. Sin datos (el silencio se cuenta desde el último dato o desde que se volvió a encender)
    v_ref := greatest(v_ult.t, (select max(fin) from pausas where equipo_id = e.id));
    if v_ref is null or now() - v_ref > make_interval(mins => e.sin_datos) then
      insert into alarmas (equipo_id, tipo, inicio, estado)
      values (e.id, 'sin_datos', coalesce(v_ref, e.creado_en), 'activa')
      on conflict (equipo_id, tipo) where fin is null do nothing;
    else
      update alarmas a
         set fin = coalesce((select min(l.registrado_en) from lecturas l
                              where l.equipo_id = e.id and l.registrado_en > a.inicio), now()),
             estado = 'resuelta'
       where a.equipo_id = e.id and a.tipo = 'sin_datos' and a.fin is null;
    end if;

    -- 2. Temperatura alta
    if v_ult.t is not null and v_ult.temp > e.umbral_alarma then
      -- Inicio del tramo actual: primera lectura después de la última lectura en rango
      select min(l.registrado_en) into v_inicio
        from lecturas l
       where l.equipo_id = e.id
         and l.registrado_en > coalesce((select max(l2.registrado_en) from lecturas l2
                                          where l2.equipo_id = e.id and l2.temperatura_c <= e.umbral_alarma),
                                        '-infinity'::timestamptz);
      select max(l.temperatura_c) into v_max
        from lecturas l where l.equipo_id = e.id and l.registrado_en >= v_inicio;

      if v_ult.t - v_inicio >= make_interval(mins => e.persistencia) then
        insert into alarmas (equipo_id, tipo, inicio, valor_max, estado)
        values (e.id, 'temperatura_alta', v_inicio, v_max, 'activa')
        on conflict (equipo_id, tipo) where fin is null do update set valor_max = excluded.valor_max;
      end if;
    elsif v_ult.t is not null then
      update alarmas a
         set fin = coalesce((select min(l.registrado_en) from lecturas l
                              where l.equipo_id = e.id and l.registrado_en > a.inicio
                                and l.temperatura_c <= e.umbral_alarma), now()),
             estado = 'resuelta'
       where a.equipo_id = e.id and a.tipo = 'temperatura_alta' and a.fin is null;
    end if;
  end loop;
end;
$$;

revoke execute on function public.evaluar_alarmas() from public, anon, authenticated;


-- =========================================================
-- 7. SIMULADOR DE RESPALDO EN LA NUBE
-- El simulador principal es el VISUAL (simulador/index.html), que corre en
-- la PC y envía por internet. Mientras está abierto manda un "latido" cada
-- minuto (simulador_latido) y este respaldo NO envía nada.
-- Si el simulador visual se cierra (o la PC se apaga), en ≤ 3 min este
-- respaldo toma el relevo: cada 5 min "mide" cada congelador y envía la
-- lectura por HTTP a la ingesta, igual que lo hará el nodo real. Así el
-- teléfono del cliente siempre tiene datos.
--
-- También se pueden simular eventos aquí: Table Editor → tabla "simulador"
-- → columna "escenario" → cambie el valor y guarde:
--   normal     funcionamiento normal
--   falla      el congelador deja de enfriar (+0,5 °C/min): alarma en ~30 min
--   puerta     puerta abierta: pico de 10 min que NO debe alarmar
--   sin_senal  el nodo deja de reportar: alarma "Sin datos" a los 15 min
-- =========================================================
create table if not exists public.simulador (
  device_id        text primary key references public.dispositivos (device_id) on delete cascade,
  token            text not null,            -- token del nodo, solo lo usa el simulador
  base             numeric(5,2) not null,    -- temperatura normal del equipo (°C)
  amplitud         numeric(4,2) not null default 1.0,  -- ciclo del compresor (°C)
  periodo_min      int not null default 60,
  escenario        text not null default 'normal'
                   check (escenario in ('normal', 'falla', 'puerta', 'sin_senal')),
  escenario_desde  timestamptz not null default now()
);
-- Dirección del proyecto y clave pública, para que el simulador llame a la ingesta
create table if not exists public.simulador_config (
  id             int primary key default 1 check (id = 1),
  url_proyecto   text not null,
  clave_publica  text not null
);
-- Hasta cuándo se considera abierto el simulador visual (lo renueva su latido)
alter table public.simulador_config add column if not exists visual_activo_hasta timestamptz;
-- Sin políticas: ningún usuario del portal puede leer estas tablas (contienen tokens)
alter table public.simulador        enable row level security;
alter table public.simulador_config enable row level security;

-- Al cambiar el escenario, se anota la hora (la falla y la puerta cuentan desde ahí)
create or replace function public.simulador_marcar_escenario()
returns trigger language plpgsql as $$
begin
  if new.escenario is distinct from old.escenario then
    new.escenario_desde := now();
  end if;
  return new;
end;
$$;
drop trigger if exists simulador_escenario on public.simulador;
create trigger simulador_escenario before update on public.simulador
  for each row execute function public.simulador_marcar_escenario();

create or replace function public.simular_sensores()
returns int
language plpgsql security definer set search_path = public, extensions
as $$
declare
  c      simulador_config;
  s      simulador;
  v_min  numeric;
  v_temp numeric;
  v_n    int := 0;
begin
  select * into c from simulador_config where id = 1;
  if c.id is null or c.url_proyecto like '%TU-PROYECTO%' then
    raise notice 'Falta configurar la tabla simulador_config (paso A5 de la guía).';
    return 0;
  end if;
  -- El simulador visual está abierto: él envía las lecturas, el respaldo descansa
  if c.visual_activo_hasta > now() then
    return 0;
  end if;

  for s in select * from simulador loop
    continue when s.escenario = 'sin_senal';   -- el nodo "se calla"
    v_min := extract(epoch from now() - s.escenario_desde) / 60;

    -- Normal: temperatura base + ciclo del compresor + ruido de la sonda
    v_temp := s.base
            + s.amplitud * sin(extract(epoch from now()) / (s.periodo_min * 60) * 2 * pi())
            + (random() - 0.5) * 0.3;
    if s.escenario = 'falla' then
      v_temp := least(s.base + 0.5 * v_min, 5) + (random() - 0.5) * 0.3;
    elsif s.escenario = 'puerta' and v_min <= 10 then
      v_temp := v_temp + 8.5;
    end if;

    perform net.http_post(
      url     := rtrim(c.url_proyecto, '/') || '/rest/v1/rpc/ingesta',
      body    := jsonb_build_object('device_id', s.device_id,
                                    'ts', floor(extract(epoch from now())),
                                    'temperatura_c', round(v_temp, 2)),
      headers := jsonb_build_object('Content-Type', 'application/json',
                                    'apikey', c.clave_publica,
                                    'X-Device-Token', s.token)
                 -- La clave "anon" antigua (empieza con eyJ) también va como Bearer
                 || case when c.clave_publica like 'eyJ%'
                         then jsonb_build_object('Authorization', 'Bearer ' || c.clave_publica)
                         else '{}'::jsonb end
    );
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

revoke execute on function public.simular_sensores() from public, anon, authenticated;

-- Latido del simulador visual: "sigo abierto". Pide un token de nodo válido
-- para que nadie más pueda apagar el respaldo.
create or replace function public.simulador_latido(jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
begin
  if not exists (select 1 from dispositivos
                  where activo and token_hash = encode(digest(coalesce($1 ->> 'token', ''), 'sha256'), 'hex')) then
    raise sqlstate 'PT401' using message = 'No autorizado.';
  end if;
  update simulador_config set visual_activo_hasta = now() + interval '3 minutes' where id = 1;
  return jsonb_build_object('ok', true, 'respaldo_en_pausa_hasta', now() + interval '3 minutes');
end;
$$;
revoke execute on function public.simulador_latido(jsonb) from public;
grant execute on function public.simulador_latido(jsonb) to anon, authenticated;


-- =========================================================
-- 8. AVISOS AL TELÉFONO (notificaciones push de la app)
-- Cuando se abre o se resuelve una alarma, la base llama a la función
-- "enviar-avisos" (supabase/functions/enviar-avisos), que manda la
-- notificación a cada teléfono del comercio que activó los avisos.
-- Configuración: paso A7 de docs/nube-paso-a-paso.md.
-- =========================================================

-- Teléfonos (o computadoras) que activaron los avisos
create table if not exists public.suscripciones_push (
  endpoint     text primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  p256dh       text not null,
  auth         text not null,
  dispositivo  text,
  creado_en    timestamptz not null default now()
);
alter table public.suscripciones_push enable row level security;  -- solo por las funciones de abajo

-- El usuario guarda (o actualiza) la suscripción de SU teléfono
create or replace function public.guardar_suscripcion(p_endpoint text, p_p256dh text, p_auth text, p_dispositivo text default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    raise sqlstate 'PT401' using message = 'Inicie sesión para activar los avisos.';
  end if;
  insert into suscripciones_push (endpoint, user_id, p256dh, auth, dispositivo)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_dispositivo, 200))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        dispositivo = excluded.dispositivo, creado_en = now();
end;
$$;

create or replace function public.borrar_suscripcion(p_endpoint text)
returns void
language sql security definer set search_path = public
as $$
  delete from suscripciones_push where endpoint = p_endpoint and user_id = auth.uid();
$$;

revoke execute on function public.guardar_suscripcion(text, text, text, text) from public, anon;
revoke execute on function public.borrar_suscripcion(text) from public, anon;
grant execute on function public.guardar_suscripcion(text, text, text, text) to authenticated;
grant execute on function public.borrar_suscripcion(text) to authenticated;

-- Dirección de la función y secreto compartido (privado: sin políticas)
create table if not exists public.avisos_config (
  id           int primary key default 1 check (id = 1),
  url_funcion  text not null,
  secreto      text not null
);
alter table public.avisos_config enable row level security;

-- Al abrirse o resolverse una alarma, pedir a la función que avise
create or replace function public.avisar_alarma()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  c        avisos_config;
  v_evento text;
begin
  if tg_op = 'INSERT' then
    v_evento := 'nueva';
  elsif new.estado = 'resuelta' and old.estado is distinct from 'resuelta' then
    v_evento := 'resuelta';
  else
    return new;
  end if;

  -- Equipo apagado: sus alarmas se cierran sin avisar al teléfono
  if exists (select 1 from pausas where equipo_id = new.equipo_id and fin is null) then
    return new;
  end if;

  select * into c from avisos_config where id = 1;
  if c.id is null or c.url_funcion like '%TU-PROYECTO%' then
    return new;   -- avisos todavía no configurados: la alarma igual se ve en la app
  end if;

  perform net.http_post(
    url     := c.url_funcion,
    body    := jsonb_build_object('alarma_id', new.id, 'evento', v_evento),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || c.secreto)
  );
  return new;
end;
$$;
revoke execute on function public.avisar_alarma() from public, anon, authenticated;

drop trigger if exists alarmas_avisar on public.alarmas;
create trigger alarmas_avisar after insert or update of estado on public.alarmas
  for each row execute function public.avisar_alarma();


-- =========================================================
-- 9. TAREAS PROGRAMADAS (pg_cron)
-- Volver a ejecutar estas líneas no duplica tareas: se reemplazan por nombre.
-- Para ver si corren: Integrations → Cron (o la tabla cron.job_run_details).
-- =========================================================

-- Cada 5 minutos: el simulador de respaldo (solo si el visual está cerrado)
select cron.schedule('rz-simular-sensores', '*/5 * * * *', $$ select public.simular_sensores(); $$);

-- Cada minuto: abrir y cerrar alarmas (el silencio también avisa)
select cron.schedule('rz-evaluar-alarmas', '* * * * *', $$ select public.evaluar_alarmas(); $$);

-- 00:15 hora CR (06:15 UTC): resumen del día anterior para la bitácora
select cron.schedule('rz-cerrar-bitacora', '15 6 * * *', $$ select public.cerrar_bitacora(); $$);

-- 03:30 hora CR (09:30 UTC): borrar lecturas crudas de más de 30 días
select cron.schedule('rz-purgar-lecturas', '30 9 * * *',
  $$ delete from public.lecturas where registrado_en < now() - interval '30 days'; $$);

-- =========================================================
-- 10. CONFIGURACIÓN DE EQUIPOS (página configuracion.html)
-- Dentro del portal, con una contraseña de técnico aparte. Permite
-- cambiar nombre, temperatura ideal, alarma y minutos de cada equipo.
-- La contraseña se guarda CIFRADA (bcrypt) y nunca va en el código.
-- Para fijarla o cambiarla (en el SQL Editor, con SU contraseña):
--   insert into admin_config (id, clave_hash) values (1, extensions.crypt('SU-CLAVE', extensions.gen_salt('bf')))
--   on conflict (id) do update set clave_hash = excluded.clave_hash;
-- Protección: tras 5 intentos fallidos, 10 minutos de bloqueo por usuario.
-- =========================================================
create table if not exists public.admin_config (
  id          int primary key default 1 check (id = 1),
  clave_hash  text not null
);
create table if not exists public.admin_intentos (
  user_id    uuid not null,
  intento_en timestamptz not null default now()
);
create index if not exists admin_intentos_idx on public.admin_intentos (user_id, intento_en desc);
alter table public.admin_config   enable row level security;  -- sin políticas: privadas
alter table public.admin_intentos enable row level security;

create or replace function public.verificar_clave_admin(p_clave text)
returns boolean
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_hash text;
begin
  if auth.uid() is null then
    raise sqlstate 'PT401' using message = 'Inicie sesión primero.';
  end if;
  if (select count(*) from admin_intentos
       where user_id = auth.uid() and intento_en > now() - interval '10 minutes') >= 5 then
    raise sqlstate 'PT429' using message = 'Demasiados intentos. Espere 10 minutos e intente de nuevo.';
  end if;
  select clave_hash into v_hash from admin_config where id = 1;
  if v_hash is null then
    raise sqlstate 'PT409' using message = 'Todavía no hay contraseña de configuración. Fíjela en Supabase (schema.sql, sección 10).';
  end if;
  if crypt(coalesce(p_clave, ''), v_hash) = v_hash then
    delete from admin_intentos where user_id = auth.uid();
    return true;
  end if;
  insert into admin_intentos (user_id) values (auth.uid());
  return false;
end;
$$;

create or replace function public.guardar_equipo(
  p_clave text, p_equipo_id uuid, p_nombre text, p_meta numeric, p_umbral numeric,
  p_min_persistencia int, p_min_sin_datos int
)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_nombre text := btrim(coalesce(p_nombre, ''));
begin
  -- Si la contraseña es incorrecta se RESPONDE (no se lanza error): así el
  -- intento fallido queda guardado y cuenta para el bloqueo de 5 intentos.
  if not verificar_clave_admin(p_clave) then
    return jsonb_build_object('ok', false, 'error', 'Contraseña de configuración incorrecta.');
  end if;
  if not puede_ver_equipo(p_equipo_id) then
    raise sqlstate 'PT403' using message = 'Ese equipo no pertenece a su comercio.';
  end if;
  -- Validaciones en palabras sencillas (también se revisan en la página)
  if length(v_nombre) < 2 or length(v_nombre) > 40 then
    raise sqlstate 'PT400' using message = 'El nombre debe tener entre 2 y 40 caracteres.';
  end if;
  if p_meta is null or p_umbral is null or p_meta < -40 or p_umbral > 20 then
    raise sqlstate 'PT400' using message = 'Revise las temperaturas: deben estar entre −40 °C y 20 °C.';
  end if;
  if p_meta >= p_umbral then
    raise sqlstate 'PT400' using message = 'La temperatura ideal debe ser más fría que la de alarma.';
  end if;
  if p_min_persistencia is null or p_min_persistencia not between 5 and 240 then
    raise sqlstate 'PT400' using message = 'Los minutos antes de alarmar deben estar entre 5 y 240.';
  end if;
  if p_min_sin_datos is null or p_min_sin_datos not between 10 and 240 then
    raise sqlstate 'PT400' using message = 'Los minutos sin datos deben estar entre 10 y 240.';
  end if;

  update equipos
     set nombre = v_nombre, meta = round(p_meta, 1), umbral_alarma = round(p_umbral, 1),
         min_persistencia = p_min_persistencia, min_sin_datos = p_min_sin_datos
   where id = p_equipo_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- Apagar el monitoreo de un equipo (mantenimiento o falla), con motivo
create or replace function public.pausar_equipo(p_clave text, p_equipo_id uuid, p_motivo text)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if not verificar_clave_admin(p_clave) then
    return jsonb_build_object('ok', false, 'error', 'Contraseña de configuración incorrecta.');
  end if;
  if not puede_ver_equipo(p_equipo_id) then
    raise sqlstate 'PT403' using message = 'Ese equipo no pertenece a su comercio.';
  end if;
  if length(v_motivo) < 3 or length(v_motivo) > 200 then
    raise sqlstate 'PT400' using message = 'Escriba el motivo (entre 3 y 200 caracteres).';
  end if;
  if exists (select 1 from pausas where equipo_id = p_equipo_id and fin is null) then
    raise sqlstate 'PT409' using message = 'Ese equipo ya está apagado.';
  end if;
  insert into pausas (equipo_id, motivo, apagado_por) values (p_equipo_id, v_motivo, auth.uid());
  -- Cerrar sus alarmas abiertas (sin aviso: ver avisar_alarma)
  update alarmas set fin = now(), estado = 'resuelta' where equipo_id = p_equipo_id and fin is null;
  return jsonb_build_object('ok', true);
end;
$$;

-- Volver a encender el monitoreo
create or replace function public.reanudar_equipo(p_clave text, p_equipo_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
begin
  if not verificar_clave_admin(p_clave) then
    return jsonb_build_object('ok', false, 'error', 'Contraseña de configuración incorrecta.');
  end if;
  if not puede_ver_equipo(p_equipo_id) then
    raise sqlstate 'PT403' using message = 'Ese equipo no pertenece a su comercio.';
  end if;
  update pausas set fin = now() where equipo_id = p_equipo_id and fin is null;
  if not found then
    raise sqlstate 'PT409' using message = 'Ese equipo ya está encendido.';
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.pausar_equipo(text, uuid, text) from public, anon;
revoke execute on function public.reanudar_equipo(text, uuid) from public, anon;
grant execute on function public.pausar_equipo(text, uuid, text) to authenticated;
grant execute on function public.reanudar_equipo(text, uuid) to authenticated;

revoke execute on function public.verificar_clave_admin(text) from public, anon;
revoke execute on function public.guardar_equipo(text, uuid, text, numeric, numeric, int, int) from public, anon;
grant execute on function public.verificar_clave_admin(text) to authenticated;
grant execute on function public.guardar_equipo(text, uuid, text, numeric, numeric, int, int) to authenticated;


-- Permisos de service_role sobre TODAS las tablas (incluidas las creadas en las secciones 7 y 8)
grant all on all tables in schema public to service_role;
