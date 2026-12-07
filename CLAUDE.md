# Monitoreo RZ: contexto del proyecto

Proyecto universitario del curso **CEM-904 Internet de las Cosas** (Universidad Fidélitas, 2026).

**Refrigeración RZ** monitorea la temperatura de congeladores. El cliente ficticio es **Carnicería Puriscaleña**, que tiene 2 congeladores (`rz-0001` y `rz-0002`).

Es un trabajo universitario: todo debe ser **simple y didáctico**, y lo prioritario es el monitoreo, no el sitio comercial.

## Los 4 objetivos (todos cumplidos y funcionando)
1. **Simulador visual del sensor.** Corre solo en la PC y envía las lecturas por internet, igual que lo haría el ESP32 + DS18B20.
2. **App de teléfono instalable desde Chrome (PWA)**, con alarmas y avisos push.
3. **Página web simple:** `index.html` es una sola página con anclas, más "Acceso clientes" (`login.html`), que lleva al portal.
4. **30 días de lecturas** guardados en Supabase (plan gratuito). Después de ese plazo queda solo el resumen diario.

Las lecturas llegan **cada 5 min**.

## Arquitectura
```
Simulador (PC) / ESP32 ──POST rpc/ingesta──► Supabase (Postgres + RLS + pg_cron + Edge Function)
                                                   │
                         Portal/PWA (GitHub Pages) ◄┘  + avisos push (web-push, VAPID)
```
- **Publicación:**
  - Sitio: **https://refrigeracionrz.com**. El dominio se compró en Cloudflare Registrar el 2026-12-07. El DNS está en Cloudflare con 4 registros A de GitHub y un CNAME `www`, en modo "DNS only". El archivo `CNAME` está en la raíz.
  - La dirección vieja https://javisk4.github.io/monitoreo-rz/ redirige sola al dominio.
  - Repositorio público: `javisk4/monitoreo-rz`, rama `main`.
- **Supabase:**
  - Proyecto `lmxvqpfclzxtwbuhvkjt`.
  - La URL y la clave pública están en `js/config.js` (modo `"supabase"`). Ese archivo se publica a propósito, porque solo contiene claves públicas.
- **Front-end:**
  - HTML/CSS/JS con módulos ES, sin frameworks.
  - Chart.js 4.4.1 para las gráficas.
  - jsPDF 2.5.1 + jspdf-autotable 3.8.2 (desde cdnjs) para el reporte PDF.

## Mapa de archivos
| Ruta | Qué es |
|---|---|
| `supabase/schema.sql` | Esquema completo e **idempotente**: tablas, GRANTs, RLS, funciones RPC, cron |
| `supabase/datos-puriscalena.sql` | Datos del cliente, equipos, tokens e historial inicial |
| `supabase/functions/enviar-avisos/index.ts` | Edge Function de avisos push. Se pega en el editor web de Supabase, con Verify JWT desactivado |
| `js/portal/rules.js` | Reglas de alarma, modo presentación (`reglasVigentes`) y pausas (`pausaActiva`) |
| `js/portal/data-supabase.js` / `data-local.js` | Acceso a datos: nube o laboratorio local |
| `js/portal/ui.js`, `charts.js`, `stats.js`, `reporte.js`, `push.js` | Interfaz, gráficas, resúmenes, PDF y avisos |
| `js/portal/pages/*.js` | Lógica de cada página: portal, equipo, alarmas, bitácora y configuración |
| `sw.js`, `manifest.webmanifest`, `js/pwa.js` | PWA. `sw.js` usa `cache:"no-cache"`; hay que subir `VERSION` cuando cambia |
| `simulador/` | Simulador visual: reloj en un Worker, latido, manejo de `en_pausa` |
| `herramientas/abrir-simulador.cmd` + `servidor-simulador.mjs` | Abren el simulador en `http://127.0.0.1:5500` |
| `servidor/servidor-local.js` | Laboratorio local sin internet (`npm.cmd run servidor`) |
| `docs/` | Guías: `nube-paso-a-paso.md`, `esp32-api.md`, `laboratorio-local.md`, `portal-README.md`, `notificaciones.md` |
| `_config.yml` | Jekyll **excluye** `simulador/`, `servidor/`, `herramientas/`, `supabase/`, `tests/` y `docs/` |

## Base de datos (resumen)
- **Tablas:**
  - Configuración del cliente: `comercios` → `equipos` → `dispositivos`. Los dispositivos guardan `token_hash`.
  - `lecturas`: la clave única es (equipo, registrado_en) y el rango válido va de −50 a 60 °C.
  - Datos calculados: `alarmas`, `pausas` y `bitacora_diaria`.
  - Además: `suscripciones_push`, `admin_config` (contraseña del técnico en bcrypt, bloqueo tras 5 intentos) y `simulador_config`.
- **RPC:**
  - `ingesta(jsonb)` recibe el token en el header `X-Device-Token` o en el cuerpo.
  - Evaluación y simulación: `evaluar_alarmas()`, `simular_sensores()`, `simulador_latido(jsonb)`.
  - Avisos push: `guardar_suscripcion` / `borrar_suscripcion`.
  - Configuración del técnico: `verificar_clave_admin`, `guardar_equipo`, `pausar_equipo`, `reanudar_equipo`.
  - El trigger `avisar_alarma` dispara los avisos push.
- **Respaldo en la nube:** cuando el simulador visual está cerrado, pg_cron genera lecturas normales. El latido del simulador lo pausa.
- **Modo presentación:** `equipos.presentacion_hasta` hace que las reglas usen 1 min en vez de 15.
- **Pausas (mantenimiento):** se pueden apagar equipos indicando el motivo. Mientras dure la pausa se descartan las lecturas y no hay alarmas. El hueco aparece justificado en el panel, la gráfica, la bitácora y el PDF.
- **Proyectos nuevos de Supabase:** no traen GRANT automáticos. Hacen falta `grant select … to authenticated` y `grant all … to service_role`, que ya están en `schema.sql`.

## Comandos (Windows)
- PowerShell bloquea `npm.ps1`, así que el usuario debe usar **`npm.cmd run …`**.
- `npm.cmd test`: pruebas de Node (26 de 26).
- `npm.cmd run servidor`: laboratorio local en http://localhost:8080.
- `npm.cmd run claves-push`: genera claves VAPID.
- Simulador: doble clic en `herramientas\abrir-simulador.cmd` o en el acceso directo del escritorio.

## Fundamento de los cambios (decisiones y normativa)
- `docs/decisiones/` guarda las fichas `D-XXX-tema.md`, con contexto, decisión, fundamento, fuente e impacto. El índice está en su `README.md`.
- `docs/normativa/` guarda los PDF de normas y los documentos del curso. Son solo locales: no se suben a GitHub.
- Las decisiones se suelen analizar en el Proyecto de claude.ai y llegan aquí como ficha.
- **Antes de un cambio de comportamiento** (umbrales, tiempos, alarmas, retención, reportes), buscar si hay una ficha que lo respalde y citarla.
- Si el usuario pide un cambio sin ficha y es una decisión de fondo, ofrecer crear la ficha. Se actualiza el índice y se marca la ficha como "aplicada".
- En el commit se anota `Decisión: D-XXX`.

## Reglas de trabajo con el usuario
- El usuario es **principiante con la terminal**. Hay que dar instrucciones **paso a paso, de a poco** y responder en español.
- **Commit y push solo cuando lo pida.**
  - "publícalo" = commit + push a `main`.
  - Después, verificar que GitHub Pages ya sirve la versión nueva (tarda ~1 min).
- **Si cambia `schema.sql`:**
  - Darle al usuario el archivo **completo** para pegarlo en el SQL Editor de Supabase.
  - Primero va la base de datos y después la publicación.
- **Nunca** poner en código ni en GitHub:
  - la clave `service_role`;
  - la clave VAPID privada;
  - `AVISOS_SECRETO`;
  - la contraseña de configuración, que la fijó el usuario y no se pide por chat;
  - el correo personal del usuario.
- **El simulador es solo local.** No se publica.
- **Para capturas con Edge headless:** usar un perfil propio y cerrar **solo** esa instancia, nunca todos los `msedge`.
- **Carpeta del escritorio** `C:\Users\franr\Desktop\IoT PROYECTO`:
  - Contiene "Presentación Monitoreo RZ.pptx" (10 diapositivas), "Diapositiva extra - Base de datos.pptx" (aparte), el PDF que exportó el usuario y los accesos directos al simulador y a la página.
  - **No modificar** la presentación sin que el usuario lo pida expresamente.
