# Portal de clientes — Refrigeración RZ

Monitoreo de temperatura de congeladores y cámaras frías para comercios. Es un prototipo del curso CEM-904 Internet de las Cosas (Universidad Fidélitas), con la arquitectura pensada para convertirse en un servicio real.

> **Principio clave: el silencio también avisa.** Si un sensor deja de reportar (por un corte de luz, una falla de internet o del equipo), también se genera una alarma.

## 1. Correr el portal en modo demo

El modo demo no necesita backend ni hardware: los datos se generan en el navegador.

1. Abre la carpeta del proyecto en VS Code.
2. Clic derecho sobre `login.html` → **Open with Live Server**.
   El portal usa módulos de JavaScript (`import`/`export`), así que **no funciona con doble clic** (`file://`). El sitio público sí funciona con doble clic.
3. Toca **Entrar al demo**. En el formulario también funciona `demo@refrigeracionrz.cr` con cualquier contraseña.

### Qué trae el demo

| Equipo | Tipo / perfil | Umbral de alarma | Meta |
|---|---|---|---|
| Cámara fría de res | Refrigeración · res-cerdo | > 7,0 °C | ≤ 5,0 °C |
| Congelador 1 | Congelación | > −12,0 °C | ≤ −18,0 °C |
| Vitrina de exhibición | Refrigeración · res-cerdo | > 7,0 °C | ≤ 5,0 °C |

El historial cubre 30 días con una lectura cada 5 min, con ruido y ciclos de compresor. Incluye tres eventos:

1. **Apagón nocturno** hace 3 noches (1:10 a 3:40 a. m.): un hueco sin datos en los 3 equipos. Al volver la luz, la cámara sube a ~8,5 °C durante ~40 min. Genera alarmas resueltas de "sin datos" y de "temperatura alta".
2. **Puerta abierta** ayer a las 11:20 a. m. en la vitrina: un pico de ~9 °C durante 10 min. **No** alarma porque no persiste 15 min. Aparece en *Detalle del equipo → Eventos* como "pico breve".
3. **Falla real** en el Congelador 1, iniciada 2 h antes de entrar al demo y todavía **activa**.

**Panel "Simular" (al final del panel principal):**
- *Cortar señal del Congelador 1*: el nodo deja de reportar desde hace 20 min y aparece la alarma "Sin datos" al instante.
- *Abrir puerta de la vitrina*: pico de 10 min. El equipo queda "sobre el umbral, vigilando", sin alarma.
- *Restablecer demo*: vuelve al escenario inicial.

El estado del demo (sesión, alarmas revisadas y simulaciones) se guarda en el `localStorage` del navegador.

## 2. Estructura

```
login.html · portal.html · equipo.html?id= · alarmas.html · bitacora.html
css/portal.css            estilos del portal (usa las variables de css/styles.css)
js/config.example.js      plantilla de configuración (versionada)
js/config.js              configuración local (en .gitignore)
js/portal/
  data.js                 capa de datos: elige demo o Supabase según CONFIG.mode
  demo-data.js            proveedor demo (datos simulados deterministas)
  data-supabase.js        proveedor Supabase (Auth + Postgres + RLS + Realtime)
  rules.js                reglas de alarma: funciones puras y testeables
  stats.js                estadísticas y resumen diario (bitácora)
  format.js               formatos CR: 12 h "a. m./p. m.", coma decimal, signo −
  charts.js               minigráfica SVG + gráfica Chart.js con meta/umbral
  notify.js               notificadores (consola, pantalla + sonido)
  auth.js · ui.js         sesión y utilidades de interfaz
  pages/*.js              un módulo por página
tests/                    pruebas de rules.js (navegador y Node)
supabase/schema.sql       tablas, índices, RLS, pg_cron y datos de demo
supabase/functions/       Edge Functions: ingesta (ESP32) y evaluar-alarmas
docs/                     este README, esp32-api.md, notificaciones.md
```

Ambos proveedores implementan la **misma interfaz**, documentada al inicio de `js/portal/data.js`. Cambiar de modo no toca las páginas.

## 3. Pruebas de las reglas

- **Navegador:** con Live Server, abre `tests/index.html`.
- **Node** (si está instalado): `npm test` o `node tests/run-node.js`.

Las pruebas cubren: lectura en rango, pico corto que no alarma, falla persistente (con su inicio y su fin), silencio del nodo, hueco por apagón, congelación, meta distinta del umbral y que una alarma revisada no vuelve a avisar.

## 4. Conectar Supabase

1. Crea un proyecto en [supabase.com](https://supabase.com).
2. **SQL Editor:** pega y ejecuta `supabase/schema.sql`.
3. **Authentication → Users:** crea los usuarios (por ejemplo `demo@refrigeracionrz.cr`). El registro **no es público**: Refrigeración RZ crea las cuentas al instalar el servicio. Desactiva *Allow new users to sign up* en Authentication → Providers → Email.
4. Vuelve a ejecutar la última instrucción del SQL (`insert into usuarios_comercio …`) para asignar el usuario a su comercio.
5. Copia `js/config.example.js` como `js/config.js` y completa:
   ```js
   mode: "supabase",
   supabaseUrl: "https://TU-PROYECTO.supabase.co",
   supabaseAnonKey: "TU-ANON-KEY"   // Project Settings → API → anon public
   ```
   **Nunca** pongas la `service_role` key en el frontend: solo va en las Edge Functions, como secreto del servidor.
6. **Edge Functions** (requiere [Supabase CLI](https://supabase.com/docs/guides/cli)):
   ```powershell
   Copy-Item js/portal/rules.js supabase/functions/_shared/rules.js
   supabase functions deploy ingesta --no-verify-jwt
   supabase secrets set CRON_SECRET=<secreto largo y aleatorio>
   supabase functions deploy evaluar-alarmas --no-verify-jwt
   ```
7. Activa la tarea `rz-evaluar-alarmas` de la sección 5 de `schema.sql`: reemplaza la URL y guarda el mismo `CRON_SECRET` en Vault.

## 5. Qué falta para producción

- **Hosting con HTTPS** y dominio (por ejemplo Netlify, Cloudflare Pages o GitHub Pages).
- **Plan de Supabase.** Los proyectos gratuitos se **pausan tras 7 días sin actividad**: eso rompería la vigilancia 24/7. Para clientes reales hace falta el plan Pro, o al menos un monitoreo externo que confirme que `evaluar-alarmas` corre.
- **Vigilar al vigilante:** un servicio externo de *heartbeat* (por ejemplo Healthchecks.io) que avise si la tarea de las 5 min deja de ejecutarse.
- **Notificaciones fuera del navegador** (push, Pushover, SMS, llamada): ver `docs/notificaciones.md`.
- **Firmware del ESP32** según `docs/esp32-api.md` (tokens únicos por nodo y búfer local para cortes de internet).
- Pantalla de administración para que RZ cree comercios, equipos y tokens sin usar SQL.
- Probar el SQL y las Edge Functions en un proyecto real (en esta versión no se ejecutaron).
- Revisar con el cliente los textos de la bitácora frente a lo que le pida su inspector de SENASA. El portal *ayuda* a llevar el registro; **no certifica** el cumplimiento.
