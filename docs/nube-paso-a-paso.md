# Poner el monitoreo en la nube, paso a paso

Con esta guía, el portal de **Carnicería Puriscaleña** queda funcionando las 24 horas en internet, **sin la computadora encendida**:

- Se abre como página web en la computadora.
- Se instala como app en el teléfono (desde Chrome) y **avisa con notificaciones** cuando hay una alarma.
- Los dos ven **los mismos datos**, porque leen de la misma base de datos (30 días de lecturas).
- El **simulador visual** (en su PC) hace de sensores: sus lecturas salen por internet hasta Supabase. Si lo cierra, un **respaldo en la nube** sigue enviando lecturas normales cada 5 min.

```
ESTA PC                                  INTERNET (Supabase)                         CLIENTE
Simulador visual ──HTTPS──► Ingesta ──► Base de datos (30 días) ◄── Alarmas (cada minuto)
(sensor, ESP32, router)                        │        └─► enviar-avisos ──► Notificación
   │ "latido": sigo abierto                    ▼                               en el teléfono
   └─► si se cierra, el respaldo en la nube envía cada 5 min      Teléfono (app) y PC (página web)
```

Necesita dos cuentas gratuitas: **Supabase** (base de datos) y **GitHub** (publicar la página). Tiempo aproximado: 1 hora.

---

## Parte A: Supabase (base de datos, simulador y alarmas)

### A1. Crear la cuenta y el proyecto
1. Entre a **https://supabase.com** y toque **Start your project**. Puede registrarse con su cuenta de GitHub o con un correo.
2. Toque **New project** y complete:
   - **Name:** `monitoreo-rz`
   - **Database Password:** toque *Generate a password* y **guárdela** en un lugar seguro. Para este proyecto no la va a necesitar, pero no se puede recuperar.
   - **Region:** *East US (North Virginia)*, la más cercana a Costa Rica.
   - **Plan:** Free.
3. Toque **Create new project** y espere unos 2 minutos, hasta que el proyecto esté listo.

### A2. Crear las tablas y funciones
1. En el menú de la izquierda, abra **SQL Editor**.
2. Abra en VS Code el archivo `supabase/schema.sql`, seleccione todo (`Ctrl + A`) y cópielo (`Ctrl + C`).
3. Péguelo en el SQL Editor de Supabase y toque **Run** (o `Ctrl + Enter`).
4. Si aparece un aviso de *"destructive operation"*, toque **Run this query**. Es normal: el archivo prepara las tablas.
5. Debe decir **Success. No rows returned**.

### A3. Crear el usuario del cliente
1. En el menú, abra **Authentication → Users**.
2. Toque **Add user → Create new user**:
   - **Email:** `cliente@puriscalena.cr`. No hace falta que el correo exista.
   - **Password:** elija una y anótela. Con ella entra al portal.
   - Marque **Auto Confirm User**.
3. Toque **Create user**.
4. Para que nadie más pueda registrarse, vaya a **Authentication → Sign In / Providers** (en algunas versiones, **Providers → Email**) y **desactive** *Allow new users to sign up*. Guarde.

### A4. Copiar la dirección y la clave pública
1. Arriba, toque el botón **Connect** (o vaya a **Project Settings → API Keys**).
2. Copie estos dos valores:
   - **Project URL**, por ejemplo `https://abcdxyz.supabase.co`
   - **Publishable key** (`sb_publishable_...`). Si no aparece, use la **anon public** de la pestaña *Legacy API keys* (empieza con `eyJ...`).
3. **Nunca** copie la *secret key* ni la *service_role*: esas dan control total y no deben salir de Supabase.

La clave pública **sí** se puede compartir. Por diseño va dentro de la página web, y los datos los protege la seguridad por usuario (Row Level Security).

### A5. Cargar el cliente, sus congeladores y el simulador
1. En VS Code abra `supabase/datos-puriscalena.sql` y cópielo completo.
2. En Supabase, abra **SQL Editor → New query** y péguelo.
3. **Antes de ejecutarlo**, busque la sección `-- 4.` y reemplace los dos valores entre comillas:
   - `https://TU-PROYECTO.supabase.co` → su **Project URL**
   - `TU-CLAVE-PUBLICA` → su **clave pública**
4. Toque **Run**. Al final debe aparecer una tabla con **Congelador 1** y **Congelador 2**, unas 2000 lecturas cada uno (7 días de historial) y `usuarios = 1`.

### A6. Comprobar que el simulador funciona
Espere unos 10 minutos y ejecute esto en el SQL Editor:

```sql
select e.nombre, max(l.registrado_en) as ultima_lectura, count(*) filter (where l.recibido_en > now() - interval '15 minutes') as recientes
  from equipos e join lecturas l on l.equipo_id = e.id group by e.nombre;
```

Si `recientes` es 2 o 3 para cada congelador, el simulador está enviando datos. Si sale 0, revise los errores de envío:

```sql
select status_code, content, created from net._http_response order by created desc limit 5;
```

Un `401` o `404` casi siempre significa que la URL o la clave del paso A5 quedaron mal copiadas. Corríjalas en **Table Editor → simulador_config**.

### A7. Avisos al teléfono (notificaciones push)
1. En VS Code, terminal: `npm.cmd run claves-push`. Aparecen 4 valores; **no cierre la terminal** todavía.
2. En Supabase: **Edge Functions → Deploy a new function → Via Editor**.
   - Nombre: `enviar-avisos`
   - Borre el ejemplo y pegue todo el archivo `supabase/functions/enviar-avisos/index.ts`.
   - Toque **Deploy function**.
3. En la función, abra **Details** (o *Settings*) y **desactive *Verify JWT*** (o *Enforce JWT Verification*). Guarde. La función usa su propio secreto.
4. **Edge Functions → Secrets → Add new secret**: agregue los 4 valores que mostró la terminal (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` con su correo y `AVISOS_SECRETO`).
5. En el **SQL Editor**, pegue la instrucción `insert into avisos_config ...` que mostró la terminal. Antes, reemplace `TU-PROYECTO` y luego toque **Run**.

La clave **privada** y el **secreto** solo van en Supabase: nunca en el código ni en GitHub.

---

## Parte B: GitHub Pages (publicar la página)

### B1. Conectar el portal con Supabase
**Envíeme por el chat** la Project URL, la clave pública (paso A4) y la `VAPID_PUBLIC_KEY` (paso A7). Las tres son públicas. Con ellas creo `js/config.js` y hago el commit. Desde ese momento el portal usa los datos de la nube en lugar del modo demo.

### B2. Crear la cuenta de GitHub
Entre a **https://github.com/signup** y cree la cuenta. El nombre de usuario aparecerá en la dirección de la página: `https://SU-USUARIO.github.io/monitoreo-rz/`.

### B3. Subir el proyecto desde VS Code
1. En VS Code, abra el panel **Source Control** (el ícono de ramas, a la izquierda, o `Ctrl + Shift + G`).
2. Toque **Publish Branch** (o **Publish to GitHub**).
3. VS Code pide iniciar sesión en GitHub: acepte. Se abre el navegador para autorizar.
4. Elija **Publish to GitHub public repository** y póngale de nombre `monitoreo-rz`.

> GitHub Pages gratis requiere que el repositorio sea **público**. No contiene contraseñas: los tokens de los sensores se generan dentro de Supabase y no están en el código.

### B4. Activar GitHub Pages
1. En github.com, abra su repositorio `monitoreo-rz` → **Settings → Pages**.
2. En **Source**, elija **Deploy from a branch**. En **Branch**, elija `main` y la carpeta `/ (root)`. Toque **Save**.
3. Espere 1 o 2 minutos y recargue la página. Arriba aparece: *"Your site is live at https://SU-USUARIO.github.io/monitoreo-rz/"*.

### B5. Avisarle a Supabase la dirección de la página
En Supabase: **Authentication → URL Configuration → Site URL** → pegue `https://SU-USUARIO.github.io/monitoreo-rz/` y guarde. Esto sirve para que el enlace de "¿Olvidaste tu contraseña?" lleve a su página.

---

## Parte C: Usarlo en la computadora y en el teléfono

| Dónde | Cómo |
|---|---|
| **Computadora** | Abra `https://SU-USUARIO.github.io/monitoreo-rz/` → **Ingresar al monitoreo** → correo y contraseña del paso A3. |
| **Teléfono Android** | En **Chrome**, abra la misma dirección e inicie sesión. Toque **Instalar la app en este dispositivo**, o el menú **⋮ → Instalar app** (o *Agregar a la pantalla principal*). Aparece el ícono **Monitoreo RZ**. |
| **iPhone** | En **Safari**, abra la dirección → botón **Compartir** → **Agregar a inicio**. |

Con la misma cuenta, la computadora y el teléfono muestran **exactamente los mismos datos**. La pantalla se actualiza sola cada vez que llega una lectura.

**Activar los avisos:** en el panel, toque **Activar avisos** y acepte el permiso. Aparece una notificación de prueba. Desde ese momento, cada alarma nueva o resuelta llega como notificación, aunque la app esté cerrada. En iPhone primero hay que instalar la app (iOS 16.4 o superior).

---

## Parte D: El simulador visual (para explicar y presentar)

El simulador muestra el local del cliente: los 2 congeladores con su sensor, un nodo ESP32 por congelador, el router y el camino hasta internet. Cada lectura viaja animada, y el panel **"Qué está pasando"** explica cada paso y muestra la petición HTTP real.

**Abrirlo** (en esta PC):
- Con Live Server: clic derecho sobre `simulador/index.html` → **Open with Live Server**.
- O con `npm.cmd run servidor` → `http://localhost:8080/simulador/`.

**Conectarlo a Supabase** (una sola vez): toque **⚙ Conexión** → *Supabase (internet)* y complete:
- Project URL y clave pública (paso A4).
- Tokens de `rz-0001` y `rz-0002`: Supabase → **Table Editor → simulador**, columna `token`.
- Dirección del portal (la de GitHub Pages), para el botón **Ver portal**.

Todo se guarda solo en ese navegador. Con *Laboratorio en esta PC* envía al servidor local en lugar de Supabase.

| Control | Qué simula | Qué ve el cliente en el teléfono |
|---|---|---|
| 🚪 Abrir / cerrar puerta | Puerta abierta: la temperatura sube | Si se cierra a tiempo, **no** hay alarma (pico normal) |
| ⚠ Falla del equipo | El compresor deja de enfriar | **Alarma de temperatura alta** + notificación |
| 🔌 Desconectar sensor | La sonda da −127 °C y la ESP32 no envía | **Alarma "Sin datos"**: el silencio también avisa |
| Control manual | Usted fija la temperatura con el deslizador | La lectura exacta que eligió |
| 🌐 Cortar internet | Las ESP32 guardan las lecturas en memoria | "Sin datos"; al volver llega todo en un lote y la gráfica queda completa |
| 💡 Corte de luz | Se apagan compresores, nodos y router | "Sin datos" y un hueco en la gráfica |

**Modo presentación** (arriba a la derecha): una lectura cada 10 s, física 10× más rápida, y el servidor usa reglas de **1 minuto** en lugar de 15. Una falla se ve en el teléfono en unos 2–3 minutos. Se apaga solo 5 minutos después de la última lectura. **Modo real:** una lectura cada 5 min, alarmas a los 15 min.

**Respaldo en la nube:** mientras el simulador está abierto, cada minuto le avisa a Supabase "sigo abierto". Si lo cierra o apaga la PC, en menos de 3 minutos la nube toma el relevo y envía lecturas normales cada 5 min, así el teléfono siempre tiene datos. También puede simular eventos desde **Table Editor → simulador → escenario** (`falla`, `puerta`, `sin_senal`, `normal`).

---

## Si algo no funciona

| Problema | Solución |
|---|---|
| "Correo o contraseña incorrectos" | Revise el usuario en Authentication → Users. Debe estar confirmado (paso A3). |
| "Tu usuario no tiene un comercio asignado" | Ejecute otra vez la sección `-- 5.` de `datos-puriscalena.sql`. |
| No llegan lecturas nuevas | Paso A6. Si usa el simulador visual, revise el panel "Qué está pasando": muestra el error exacto. |
| El simulador dice "401" | Los tokens de ⚙ Conexión no coinciden con la tabla `simulador`. |
| No llegan notificaciones | Revise el paso A7 (función desplegada, *Verify JWT* desactivado, 4 secretos, fila en `avisos_config`). En **Edge Functions → enviar-avisos → Logs** se ve cada envío. |
| La página de GitHub muestra el **modo demo** | Falta el paso B1 (`js/config.js`). |
| El teléfono no ofrece "Instalar app" | Use Chrome y la dirección `https://...github.io/...`. Con `http://` no se puede instalar. |
| El proyecto de Supabase dice **Paused** | Los proyectos gratuitos se pausan tras 7 días sin uso. Entre a supabase.com y toque **Restore**. Abra el portal al menos una vez por semana. |

## Límites (para mencionar en la presentación)

- **Es un prototipo:** los datos son simulados y el plan gratuito de Supabase no garantiza funcionamiento continuo. Para clientes reales haría falta el plan Pro y un servicio externo que vigile que las tareas sigan corriendo.
- **Avisos:** llegan como notificación de la app. En iPhone solo con la app instalada (iOS 16.4+). WhatsApp o SMS serían una fase siguiente (`docs/notificaciones.md`).
- **El ESP32 real** usará la misma dirección y el mismo formato que el simulador (`docs/esp32-api.md`). Solo cambia de dónde salen los datos.
