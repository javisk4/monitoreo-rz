# D-008 · Rediseño comercial del sitio público
- Fecha: 2026-12-07
- Estado: aplicada (2026-12-07). Reemplaza a D-006.
- Fuente: documento de mejoras de la página entregado por el usuario (RZ) en la sesión de Claude Code del 2026-12-07, más sus respuestas a las dudas.

## Contexto
El sitio público tenía cuatro páginas (Inicio, Servicios, Monitoreo y Contacto), trataba de "usted" y decía "más de 30 años de experiencia".

RZ quiere un sitio pensado para quien llega desde Google Maps en el teléfono con la refri fallando. Debe entender en 3 segundos qué hace RZ y dónde, y poder escribir por WhatsApp sin hacer scroll.

## Decisión
1. **Seis páginas**, cada una con su propia dirección:
   - Inicio (`index.html`);
   - Hogar (`hogar.html`);
   - Comercio (`comercio.html`);
   - Monitoreo (`monitoreo.html`), con la etiqueta **"Próximamente"** para dar el mensaje de que va en serio;
   - Cómo trabajamos (`como-trabajamos.html`);
   - Trabajos y reseñas (`trabajos.html`).

   `servicios.html` y `contacto.html` redirigen al Inicio.
2. **"Acceso clientes"** queda como un enlace discreto en el menú, para entrar al portal.
3. **Trato de "tú"**, en español de Costa Rica.
4. **Colores:** se mantienen los originales de RZ, azul marino `#1B2A4A` y ámbar `#F2A900`. El documento proponía `#0F2340` y `#F2A63A`, pero el usuario decidió dejar los de siempre.
5. **Letra:** solo Inter, también en el portal.
6. **Correo del sitio:** `contacto@refrigeracionrz.com`.
7. **WhatsApp:** cada botón abre wa.me/50671738080 sin mensaje escrito, para que el cliente use sus propias palabras (cambio de RZ, 2026-12; antes llevaba un mensaje según la página).
8. **Visita de diagnóstico:** ₡10.000 + IVA, y no se cobra si se hace la reparación. Es el único precio que aparece.
9. **Reseñas:** se toman de `data/resenas.json`, que se edita a mano. Solo reseñas reales y con el texto tal cual.
10. **Fotos:**
    - las originales se guardan en `imagenes/originales/` y **no se publican**;
    - un script genera versiones WebP en `imagenes/optimizadas/`;
11. **No aparece en el sitio:**
    - años de experiencia;
    - "total prioridad", "los mejores" ni tiempos garantizados;
    - Ministerio de Salud;
    - promociones;
    - otros precios;
    - el monitoreo como si ya se pudiera contratar;
    - datos inventados.

## Fundamento
- **Celular primero:** la mayoría de las visitas llegan desde Google Maps en el teléfono.
- **Páginas separadas:** cada página puede aparecer en Google con búsquedas distintas, como "reparación de refrigeradoras" o "refrigeración comercial".
- **Fotos originales fuera del repositorio:** el repositorio es público y las fotos originales pesan mucho.

## Impacto en el sistema
- **Sitio público:** las páginas nuevas, `css/sitio.css`, `js/sitio.js`, `data/resenas.json`, `imagenes/`, `sitemap.xml` y `robots.txt`.
- **Herramientas:** `herramientas/optimizar-imagenes.mjs`, que usa sharp.
- **Portal:** solo colores y letra (`css/styles.css`), y los enlaces del menú en `login.html` y `crear-contrasena.html`.
- **Presentación del curso:** el sitio público se verá distinto. Por eso se publica cuando RZ lo indique.

## Resultado (2026-12-07)
- **Fotos:** RZ eligió 8 de las 11. No van la foto principal del Inicio, la del reporte en el celular ni la del sensor de Monitoreo, y esos espacios se quitaron. Por ahora no hay galería ni carrusel de trabajos; RZ decidió quitarlos hasta tener fotos suficientes.
- **Reseñas:** Lilyan, Alkinson y Sharon, mostradas con nombre e inicial del apellido.
- **Lighthouse (celular, servidor local):** rendimiento 96–99, accesibilidad 100, buenas prácticas 100 y SEO 100 en las seis páginas.
