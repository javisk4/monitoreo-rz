# D-006 · Sitio público en páginas separadas y con texto sutil
- Fecha: 2026-12-07
- Estado: reemplazada por D-008 (2026-12-07)
- Fuente: indicación del usuario (RZ) en la sesión de Claude Code del 2026-12-07

## Contexto
La página principal tenía todo en una sola pantalla larga con anclas (#monitoreo, #servicios…). Además daba detalles técnicos, como el ESP32, "una lectura cada 5 minutos" o cómo funciona el sistema por dentro.

## Decisión
- **Páginas separadas:**
  - `index.html` (Inicio), `servicios.html`, `monitoreo.html` y `contacto.html`;
  - más "Acceso clientes" (`login.html`).
- **El menú enlaza a cada página** y no a secciones de la misma página.
- **Texto corto y sutil**, sin explicaciones técnicas ni componentes. Quien se interese, contacta a RZ por WhatsApp o teléfono.
- **Revisión para teléfono:**
  - tarjetas compactas (ícono al lado);
  - zonas en una fila;
  - pie de página reducido, porque el horario y las zonas están en Contacto;
  - botón del menú corregido.

## Fundamento
- No saturar al cliente con información.
- No revelar detalles técnicos del sistema, que es el producto de RZ.

## Impacto en el sistema
- **Sitio público:** las 4 páginas.
- **Estilos:** `css/styles.css`.
- **Menú:** en `login.html` y `crear-contrasena.html`.
- **El portal no cambia.**
