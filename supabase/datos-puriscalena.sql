-- =========================================================
-- Refrigeración RZ — Datos del cliente de ejemplo: Carnicería Puriscaleña
-- Paso 2 de docs/nube-paso-a-paso.md (después de schema.sql).
--
-- ANTES de ejecutar, reemplace en la sección 4 los dos valores:
--   TU-PROYECTO      → la dirección de su proyecto (Project URL)
--   TU-CLAVE-PUBLICA → la clave pública (anon / publishable)
-- Se puede volver a ejecutar: no duplica nada.
-- =========================================================

-- 1. El cliente y sus 2 congeladores
insert into public.comercios (id, nombre, tipo, provincia, telefono_contacto) values
  ('00000000-0000-4000-8000-000000000001', 'Carnicería Puriscaleña', 'Carnicería', 'San José', null)
on conflict (id) do update set nombre = excluded.nombre;

insert into public.equipos (id, comercio_id, nombre, tipo, perfil, umbral_alarma, meta, device_id) values
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001',
   'Congelador 1', 'congelacion', 'congelado', -12.0, -18.0, 'rz-0001'),
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000001',
   'Congelador 2', 'congelacion', 'congelado', -12.0, -18.0, 'rz-0002')
on conflict (id) do nothing;

-- 2. Un nodo (sensor) por congelador, cada uno con su token al azar.
--    En la base solo queda el hash del token; el token en claro lo guarda
--    la tabla privada "simulador", que hace de ESP32.
do $$
declare
  r     record;
  v_tok text;
begin
  for r in select * from (values
      ('rz-0001', '00000000-0000-4000-8000-000000000101'::uuid, -19.2, 1.2, 60),
      ('rz-0002', '00000000-0000-4000-8000-000000000102'::uuid, -19.6, 1.0, 50)
    ) as v (device_id, equipo_id, base, amplitud, periodo_min)
  loop
    if not exists (select 1 from public.dispositivos where device_id = r.device_id) then
      v_tok := encode(extensions.gen_random_bytes(24), 'hex');
      insert into public.dispositivos (device_id, equipo_id, token_hash)
      values (r.device_id, r.equipo_id, encode(extensions.digest(v_tok, 'sha256'), 'hex'));
      insert into public.simulador (device_id, token, base, amplitud, periodo_min)
      values (r.device_id, v_tok, r.base, r.amplitud, r.periodo_min);
    end if;
  end loop;
end $$;

-- 3. Historial: 7 días de lecturas cada 5 min, para que las gráficas
--    tengan datos desde el primer día. Desde ahora llegan por el simulador.
insert into public.lecturas (equipo_id, temperatura_c, registrado_en)
select d.equipo_id,
       round((s.base + s.amplitud * sin(extract(epoch from t) / (s.periodo_min * 60) * 2 * pi())
              + (random() - 0.5) * 0.3)::numeric, 2),
       t
  from public.simulador s
  join public.dispositivos d on d.device_id = s.device_id
 cross join generate_series(date_trunc('hour', now()) - interval '7 days',
                            now() - interval '5 minutes', interval '5 minutes') as t
on conflict (equipo_id, registrado_en) do nothing;

update public.equipos e
   set ultimo_dato_en = (select max(registrado_en) from public.lecturas l where l.equipo_id = e.id)
 where e.comercio_id = '00000000-0000-4000-8000-000000000001';

-- 4. Configuración del simulador: REEMPLACE LOS DOS VALORES
insert into public.simulador_config (id, url_proyecto, clave_publica) values
  (1, 'https://TU-PROYECTO.supabase.co', 'TU-CLAVE-PUBLICA')
on conflict (id) do update
  set url_proyecto = excluded.url_proyecto, clave_publica = excluded.clave_publica;

-- 5. Asignar el usuario al cliente.
--    Primero cree el usuario en Authentication → Users → Add user
--    (correo cliente@puriscalena.cr). Si lo crea después, vuelva a
--    ejecutar solo esta instrucción.
insert into public.usuarios_comercio (user_id, comercio_id, rol)
select id, '00000000-0000-4000-8000-000000000001', 'dueño'
  from auth.users where email = 'cliente@puriscalena.cr'
on conflict do nothing;

-- 6. Comprobación: debe mostrar los 2 congeladores con lecturas y el usuario asignado
select e.nombre, e.device_id, count(l.id) as lecturas, max(l.registrado_en) as ultima,
       (select count(*) from public.usuarios_comercio u where u.comercio_id = e.comercio_id) as usuarios
  from public.equipos e
  left join public.lecturas l on l.equipo_id = e.id
 where e.comercio_id = '00000000-0000-4000-8000-000000000001'
 group by e.id
 order by e.nombre;
