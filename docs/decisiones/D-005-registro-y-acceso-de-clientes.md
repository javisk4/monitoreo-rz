# D-005 · Registro de clientes, activación de cuenta y recuperación de contraseña
- Fecha: 2026-12-07
- Estado: aplicada (2026-12-07).
  - Incluye "Crear contraseña", recuperación, "Mi cuenta", correos en español, envío por Resend y "Registrar cliente".
  - "Registrar cliente" está en `configuracion.html` y usa la Edge Function `registrar-cliente`.
- Fuente: indicación del usuario (RZ) en la sesión de Claude Code del 2026-12-07

## Contexto
Hoy los clientes se crean a mano en Supabase. El botón "¿Olvidaste tu contraseña?" envía el correo, pero no existe la página para escribir la contraseña nueva.

RZ necesita registrar a cada cliente nuevo con sus datos básicos. Además, el cliente debe poder crear su propia contraseña y recuperarla si la olvida.

## Decisión
1. **Lo registra RZ, no el cliente.**
   - El cliente entrega sus datos básicos: nombre del representante, nombre del negocio, teléfono y dirección.
   - RZ los ingresa en su panel (`configuracion.html`) con el botón **"Registrar cliente"**.
   - La configuración de cada negocio (equipos, rangos) la arma RZ a la medida.
2. **El usuario es el correo completo** que elija el cliente.
3. **Activación por enlace**, sin contraseña temporal:
   - El sistema envía un correo de invitación.
   - El cliente abre el enlace y crea su propia contraseña en la página **"Crear contraseña"**.
4. **Recuperación:** "¿Olvidaste tu contraseña?" envía un enlace a la misma página "Crear contraseña".
5. **Cambio voluntario:** en la sección **"Mi cuenta"**, el cliente puede cambiar su contraseña estando dentro.
6. **Envío de correos:**
   - Por **Resend** con el dominio propio, desde `avisos@refrigeracionrz.com`. Supabase usa el SMTP de Resend (`smtp.resend.com:465`).
   - El dominio está verificado y tiene DMARC.
   - Se descartó el Gmail de RZ porque Google no permitió crear la contraseña de aplicación.
   - Los enlaces vencen en **2 horas**: en Supabase, "Email OTP Expiration" = 7200. Lo eligió el usuario en lugar de 24 horas.
7. **El acceso total de RZ a las cuentas queda pendiente** (se revisa después). La recomendación inicial son cuentas de técnico con rol "RZ", en lugar de saltarse las contraseñas de los clientes.

## Fundamento
- **Seguridad:** una contraseña enviada por correo queda guardada en el buzón. Un enlace vence solo y la contraseña la conoce únicamente el cliente.
- **Correo completo como usuario:** es único (dos clientes pueden llamarse "juan" en distintos proveedores) y es como Supabase identifica a las personas.
- **Por qué no el correo de Supabase:** su envío gratuito solo llega a los miembros del proyecto y permite unos 2 correos por hora.
- **Por qué Resend con dominio:** sin dominio propio, Resend solo envía al correo del dueño de la cuenta. Por eso se compró refrigeracionrz.com (2026-12-07), que además da una imagen profesional.

## Impacto en el sistema
- **Supabase (configuración, sin código):** SMTP de Gmail, URL de redirección y plantillas de correo en español.
- **Base de datos:** nuevos campos en `comercios` (representante, dirección y teléfono) y una función o Edge Function `registrar-cliente` que invita al usuario con la clave de servicio.
- **Portal:**
  - página nueva `crear-contrasena.html`;
  - sección "Mi cuenta";
  - formulario "Registrar cliente" en `configuracion.html`.
- **Informe y presentación:** ninguno por ahora.
