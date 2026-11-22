# Poner el monitoreo en la nube, paso a paso

Con esta guía, el portal de **Carnicería Puriscaleña** queda funcionando las 24 horas en internet, **sin la computadora encendida**:

- Se abre como página web en la computadora.
- Se instala como app en el teléfono (desde Chrome).
- Los dos ven **los mismos datos**, porque leen de la misma base de datos.
- Un **simulador en la nube** hace de sensor: cada 5 min envía la temperatura de los 2 congeladores.

```
Simulador (Supabase, cada 5 min) ──HTTP──► Ingesta ──► Base de datos ◄── Alarmas (cada minuto)
                                                             ▲
                         Computadora (página web) ───────────┤
                         Teléfono (app instalada) ───────────┘
            Página publicada en GitHub Pages (con HTTPS)
```

Necesita dos cuentas gratuitas: **Supabase** (base de datos) y **GitHub** (publicar la página). Tiempo aproximado: 40 minutos.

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

---

## Parte B: GitHub Pages (publicar la página)

### B1. Conectar el portal con Supabase
**Envíeme por el chat la Project URL y la clave pública** (las del paso A4). Con ellas creo el archivo `js/config.js` y hago el commit. Desde ese momento el portal usa los datos de la nube en lugar del modo demo.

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

Con la misma cuenta, la computadora y el teléfono muestran **exactamente los mismos datos**. La pantalla se actualiza sola cada vez que llega una lectura (cada 5 min).

---

## Parte D: Simular eventos para la presentación

En Supabase: **Table Editor → simulador**. Haga doble clic en la celda **escenario** del congelador, escriba el valor y guarde:

| Escenario | Qué simula | Qué se ve en el portal |
|---|---|---|
| `normal` | Funcionamiento normal | Todo en verde |
| `falla` | El congelador deja de enfriar (+0,5 °C por minuto) | Pasa de −12 °C a los ~15 min. **Alarma de temperatura alta** unos 15 min después |
| `puerta` | Puerta abierta 10 min | Sube y baja sola. **No** alarma (no dura 15 min) |
| `sin_senal` | El sensor deja de reportar (corte de luz o de internet) | **Alarma "Sin datos"** a los 15 min |

Las alarmas tardan **minutos reales** (el simulador envía cada 5 min). Para la presentación, ponga `falla` en el Congelador 1 **unos 35 minutos antes**. Al terminar, vuelva a poner `normal`.

Para mostrar en vivo de dónde salen los datos: **Table Editor → lecturas** (cada fila es una lectura que llegó) e **Integrations → Cron** (las tareas que corren cada 5 min y cada minuto).

---

## Si algo no funciona

| Problema | Solución |
|---|---|
| "Correo o contraseña incorrectos" | Revise el usuario en Authentication → Users. Debe estar confirmado (paso A3). |
| "Tu usuario no tiene un comercio asignado" | Ejecute otra vez la sección `-- 5.` de `datos-puriscalena.sql`. |
| No llegan lecturas nuevas | Paso A6. |
| La página de GitHub muestra el **modo demo** | Falta el paso B1 (`js/config.js`). |
| El teléfono no ofrece "Instalar app" | Use Chrome y la dirección `https://...github.io/...`. Con `http://` no se puede instalar. |
| El proyecto de Supabase dice **Paused** | Los proyectos gratuitos se pausan tras 7 días sin uso. Entre a supabase.com y toque **Restore**. Abra el portal al menos una vez por semana. |

## Límites (para mencionar en la presentación)

- **Es un prototipo:** los datos son simulados y el plan gratuito de Supabase no garantiza funcionamiento continuo. Para clientes reales haría falta el plan Pro y un servicio externo que vigile que las tareas sigan corriendo.
- **Avisos:** las alarmas se ven en el portal. Enviarlas por WhatsApp, Telegram o SMS es la fase siguiente (`docs/notificaciones.md`).
- **El ESP32 real** usará la misma dirección y el mismo formato que el simulador (`docs/esp32-api.md`). Solo cambia de dónde salen los datos.
