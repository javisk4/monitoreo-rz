# D-009 · Configuración solo para el administrador RZ, sin contraseña de configuración
- Fecha: 2026-12-07
- Estado: aplicada
- Fuente: indicación del usuario (RZ) en la sesión de Claude Code del 2026-12-07
- Cambia: el punto "Se mantiene la contraseña de técnico" de la D-007

## Contexto
Con la D-007 el administrador RZ ya entra con su propia cuenta. Aun así, la página de configuración le pedía además la contraseña de técnico. Por otro lado, los clientes también veían "Configuración" en su menú. Podían cambiar sus equipos si conocían esa contraseña.

## Decisión
- **Solo el administrador RZ configura**: nombre, temperaturas, tiempos, apagar o encender el monitoreo y registrar clientes.
- **Con la sesión de administrador activa se entra directo**, sin contraseña de configuración.
- **El cliente ya no ve "Configuración"** en el menú. Si abre la página por un enlace, vuelve al panel.
- El laboratorio local (sin internet) sigue pidiendo su contraseña de prueba.

## Fundamento
- La protección real es la cuenta de administrador: está en la tabla `admins_rz` y se quita con una línea de SQL.
- Una segunda contraseña compartida no agrega seguridad si solo el administrador puede entrar, y complica el trabajo diario.
- Lo que configura el monitoreo de un cliente (umbrales y tiempos de alarma) debe quedar en manos del técnico.

## Impacto en el sistema
- **Base de datos** (`schema.sql`): `verificar_clave_admin` ahora solo revisa que la sesión sea de administrador (`es_admin_rz()`).
  - `guardar_equipo`, `pausar_equipo`, `reanudar_equipo` y la Edge Function `registrar-cliente` no cambian: siguen llamando a esa función.
  - Las tablas `admin_config` y `admin_intentos` quedan sin uso.
- **Portal:**
  - `js/portal/pages/configuracion.js`: entra directo para el administrador y regresa al panel a un cliente.
  - `js/portal/ui.js`: quita el enlace "Configuración" del menú de los clientes.
- **App del teléfono:** `sw.js` pasa a VERSION `rz-v5`.
