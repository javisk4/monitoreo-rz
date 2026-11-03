-- =========================================================
-- Refrigeración RZ — Esquema del portal de monitoreo (Supabase / Postgres)
--
-- Cómo usarlo: Supabase Dashboard → SQL Editor → pegar y ejecutar.
-- Es idempotente en lo posible (if not exists / or replace).
--
-- ESTADO: preparado, NO ejecutado contra un proyecto real todavía.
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

create or replace function public.es_miembro(p_comercio_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from usuarios_comercio
    where comercio_id = p_comercio_id and user_id = auth.uid()
  );
$$;

create or replace function public.puede_ver_equipo(p_equipo_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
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
         (select string_agg(
                   case a.tipo when 'temperatura_alta' then 'Temperatura alta' else 'Sin datos' end
                   || ' ' || to_char(a.inicio at time zone 'America/Costa_Rica', 'FMHH12:MI AM'),
                   '; ' order by a.inicio)
            from alarmas a
           where a.equipo_id = e.id and a.inicio >= v_desde and a.inicio < v_hasta)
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


-- =========================================================
-- 5. TAREAS PROGRAMADAS (pg_cron)
-- La detección de "sin datos" NO puede depender del navegador del
-- cliente: corre aquí, en el servidor, cada 5 minutos.
-- =========================================================

-- 00:15 hora CR (06:15 UTC): resumen del día anterior
select cron.schedule('rz-cerrar-bitacora', '15 6 * * *', $$ select public.cerrar_bitacora(); $$);

-- 03:30 hora CR (09:30 UTC): borrar lecturas crudas de más de 30 días
select cron.schedule('rz-purgar-lecturas', '30 9 * * *',
  $$ delete from public.lecturas where registrado_en < now() - interval '30 days'; $$);

-- Cada 5 minutos: llamar a la Edge Function que evalúa alarmas.
-- PENDIENTE: reemplazar TU-PROYECTO y guardar el secreto en Vault antes de activarlo:
--   select vault.create_secret('<un secreto largo y aleatorio>', 'rz_cron_secret');
-- (el mismo valor va en la variable CRON_SECRET de la Edge Function)
--
-- select cron.schedule('rz-evaluar-alarmas', '*/5 * * * *', $$
--   select net.http_post(
--     url     := 'https://TU-PROYECTO.supabase.co/functions/v1/evaluar-alarmas',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'rz_cron_secret')
--     ),
--     body    := '{}'::jsonb
--   );
-- $$);


-- =========================================================
-- 6. DATOS DE DEMO
-- Mismo escenario que el modo demo del navegador: "Carnicería Demo".
-- =========================================================

insert into public.comercios (id, nombre, tipo, provincia, telefono_contacto) values
  ('00000000-0000-4000-8000-000000000001', 'Carnicería Demo', 'Carnicería', 'San José', null)
on conflict (id) do nothing;

insert into public.equipos (id, comercio_id, nombre, tipo, perfil, umbral_alarma, meta, device_id) values
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001',
   'Cámara fría de res', 'refrigeracion', 'res-cerdo', 7.0, 5.0, 'rz-demo-01'),
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000001',
   'Congelador 1', 'congelacion', 'congelado', -12.0, -18.0, 'rz-demo-02'),
  ('00000000-0000-4000-8000-000000000103', '00000000-0000-4000-8000-000000000001',
   'Vitrina de exhibición', 'refrigeracion', 'res-cerdo', 7.0, 5.0, 'rz-demo-03')
on conflict (id) do nothing;

-- Tokens de prueba de los nodos. CAMBIARLOS en producción: cada nodo real
-- debe tener un token largo y aleatorio, distinto para cada dispositivo.
insert into public.dispositivos (device_id, equipo_id, token_hash) values
  ('rz-demo-01', '00000000-0000-4000-8000-000000000101', encode(extensions.digest('token-demo-01-cambiar', 'sha256'), 'hex')),
  ('rz-demo-02', '00000000-0000-4000-8000-000000000102', encode(extensions.digest('token-demo-02-cambiar', 'sha256'), 'hex')),
  ('rz-demo-03', '00000000-0000-4000-8000-000000000103', encode(extensions.digest('token-demo-03-cambiar', 'sha256'), 'hex'))
on conflict (device_id) do nothing;

-- 30 días de lecturas sintéticas cada 5 minutos (ciclo de compresor + ruido)
insert into public.lecturas (equipo_id, temperatura_c, registrado_en)
select e.id,
       round((s.base + s.amp * sin(extract(epoch from t) / (s.periodo * 60) * 2 * pi())
              + (random() - 0.5) * 0.3)::numeric, 2),
       t
  from (values
          ('00000000-0000-4000-8000-000000000101'::uuid,   3.4, 0.45, 40),
          ('00000000-0000-4000-8000-000000000102'::uuid, -19.2, 0.60, 60),
          ('00000000-0000-4000-8000-000000000103'::uuid,   3.9, 0.40, 36)
       ) as s (equipo_id, base, amp, periodo)
  join public.equipos e on e.id = s.equipo_id
 cross join generate_series(date_trunc('hour', now()) - interval '30 days', now(), interval '5 minutes') as t
on conflict (equipo_id, registrado_en) do nothing;

-- Usuario demo: primero créalo en Dashboard → Authentication → Users
-- (correo demo@refrigeracionrz.cr) y luego ejecuta esto para asignarle el comercio.
insert into public.usuarios_comercio (user_id, comercio_id, rol)
select id, '00000000-0000-4000-8000-000000000001', 'dueño'
  from auth.users where email = 'demo@refrigeracionrz.cr'
on conflict do nothing;
