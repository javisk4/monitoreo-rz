# D-007 · Cuenta de administrador de RZ para ver y configurar a todos los clientes
- Fecha: 2026-12-07
- Estado: aplicada (falta "Agregar equipo", que queda como paso aparte)
- Fuente: indicación del usuario (RZ) en la sesión de Claude Code del 2026-12-07

## Contexto
RZ necesita acceso total para dar mantenimiento y hacer cambios a pedido del cliente. Hasta ahora cada cuenta veía solo su comercio, y para tocar a otro cliente había que entrar directamente a Supabase.

## Decisión
- **Cuenta propia del administrador:** `monitoreo@refrigeracionrz.com`.
  - Es una cuenta nueva, sin foto.
  - Su correo se reenvía al Gmail de RZ con Email Routing.
- **No se entra a la cuenta del cliente** ni se usan sus contraseñas.
- **Tabla `admins_rz`:** quien está ahí ve todos los comercios.
  - `es_miembro` y `puede_ver_equipo` devuelven verdadero para un administrador.
- **Uso en el portal:**
  - Arriba aparece "Administrador RZ · Cliente: [lista]".
  - Se trabaja con un cliente a la vez: el elegido se recuerda en el navegador.
  - El panel, las alarmas, la bitácora y la configuración muestran solo ese cliente.
- ~~**Se mantiene la contraseña de técnico** para hacer cambios, como segunda protección.~~ Cambiado por la **D-009**: el administrador entra sin contraseña y solo él configura.

## Fundamento
- Nadie conoce las contraseñas de los clientes.
- Cada técnico tendría su propia cuenta, y se le quita el acceso con una línea de SQL.

## Impacto en el sistema
- **Base de datos** (`schema.sql`): tabla `admins_rz`, función `es_admin_rz()` y las funciones de acceso actualizadas.
- **Portal:** `data-supabase.js` (filtra por el cliente elegido) y `ui.js` (lista de clientes).
- **Pendiente:**
  - "Agregar equipo" (con su sensor) desde el panel;
  - avisos push de todos los clientes para el administrador.
