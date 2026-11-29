# Portal de clientes — Refrigeración RZ

Monitoreo de temperatura de congeladores para comercios. Prototipo del curso CEM-904 Internet de las Cosas (Universidad Fidélitas). Cliente de ejemplo: **Carnicería Puriscaleña**, con 2 congeladores. Los sensores se simulan.

> **Principio clave: el silencio también avisa.** Si un sensor deja de reportar (por un corte de luz, una falla de internet o del equipo), también se genera una alarma.

## 1. Tres formas de correrlo

| Modo | Para qué | Cómo | Datos |
|---|---|---|---|
| **Nube** (el principal) | Presentación; teléfono y computadora | [nube-paso-a-paso.md](nube-paso-a-paso.md) | Supabase. Simulador visual en la PC; respaldo en la nube si está cerrado |
| **Laboratorio** | Probar en la PC sin internet ni cuentas | [laboratorio-local.md](laboratorio-local.md) | Servidor local + simulador en la terminal |
| **Demo** | Ver las pantallas al instante | Live Server sobre `login.html` → *Entrar al demo* | Inventados en el navegador (30 días) |

Las tres usan las mismas páginas. Solo cambia la capa de datos (`js/portal/data.js`), según `CONFIG.mode`.

El portal usa módulos de JavaScript, así que **no funciona con doble clic** (`file://`): hay que abrirlo desde un servidor (Live Server, `npm run servidor` o GitHub Pages).

## 2. Reglas de alarma (lecturas cada 5 min)

| Alarma | Cuándo se activa | Cuándo se resuelve |
|---|---|---|
| Temperatura alta | 15 min seguidos sobre el umbral (−12 °C en congelación) | Con la primera lectura de vuelta en rango |
| Sin datos | 15 min sin lecturas (3 perdidas) | Cuando vuelve a llegar una lectura |

Un pico corto, como una puerta abierta, **no** alarma. En **modo presentación** (lo activa el simulador visual) ambas reglas usan 1 minuto (`reglasVigentes` en `rules.js`). "Marcar como revisada" detiene los avisos de esa alarma. Las reglas están en `js/portal/rules.js` (con pruebas) y, para la nube, en la función SQL `evaluar_alarmas()`.

## 3. App en el teléfono (PWA)

`manifest.webmanifest` + `sw.js` + `js/pwa.js` permiten instalar el portal desde Chrome como app («Monitoreo RZ»). Solo funciona con **HTTPS** (GitHub Pages) o en `localhost`. El service worker siempre pide los archivos a la red primero y nunca guarda los datos de Supabase. Sin internet, muestra `sin-conexion.html`.

**Avisos push:** cuando una alarma se abre o se resuelve, el trigger `avisar_alarma` llama a la función `supabase/functions/enviar-avisos`, que envía la notificación a los teléfonos del comercio (`js/portal/push.js` + `sw.js`).

## 4. Estructura

```
index.html                página pública única: inicio, monitoreo, cómo funciona, servicios, contacto
simulador/                simulador VISUAL de sensores (corre en la PC, envía a internet)
login.html · portal.html · equipo.html?id= · alarmas.html · bitacora.html
manifest.webmanifest · sw.js · sin-conexion.html     app instalable (PWA)
css/portal.css            estilos del portal (usa las variables de css/styles.css)
js/config.example.js      plantilla de configuración
js/pwa.js                 registro de la app y botón "Instalar app"
js/portal/
  data.js                 capa de datos: elige demo, local o Supabase según CONFIG.mode
  demo-data.js            modo demo (datos simulados deterministas)
  data-local.js           modo laboratorio (servidor local)
  data-supabase.js        modo nube (Auth + Postgres + RLS + Realtime)
  rules.js                reglas de alarma: funciones puras y testeables
  stats.js · format.js · charts.js · notify.js · auth.js · ui.js
  pages/*.js              un módulo por página
supabase/schema.sql       tablas, seguridad, ingesta, alarmas, respaldo, avisos y tareas (pg_cron)
supabase/functions/enviar-avisos   envía las notificaciones push (se pega en el editor de Supabase)
supabase/datos-puriscalena.sql   cliente, 2 congeladores, tokens, historial de 7 días
servidor/                 servidor local de laboratorio (Node, sin dependencias)
herramientas/             simulador de terminal y generador de claves push (npm.cmd run claves-push)
tests/                    pruebas de reglas e ingesta (npm test)
docs/                     guías: nube, laboratorio, API del ESP32, notificaciones
```

## 5. Pruebas

- `npm test` (o `npm.cmd test`): reglas de alarma y validación de lecturas.
- El SQL de Supabase se probó en Postgres (PGlite) con piezas que imitan las de Supabase: ingesta, tokens falsos, simulador, alarmas, seguridad por usuario y bitácora. Falta probarlo en un proyecto real (guía de la nube, paso A6).

## 6. Qué falta para producción

- **Sensores reales:** firmware del ESP32 según `docs/esp32-api.md`. Usa la misma dirección que el simulador.
- **Probar en Supabase real** la función `enviar-avisos` y las notificaciones en un teléfono (el SQL se probó en PGlite; el service worker se probó con un push simulado).
- **Plan de Supabase:** los proyectos gratuitos se pausan tras 7 días sin uso. Para clientes reales, plan Pro y un *heartbeat* externo (por ejemplo Healthchecks.io) que avise si las tareas dejan de correr.
- Pantalla de administración para que RZ cree comercios, equipos y tokens sin usar SQL.
- Revisar con el cliente los textos de la bitácora frente a lo que le pida su inspector de SENASA. El portal *ayuda* a llevar el registro; **no certifica** el cumplimiento.
