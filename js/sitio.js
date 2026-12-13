/* =========================================================
   Refrigeración RZ: funciones del SITIO PÚBLICO (ficha D-008)
   El menú, los íconos y el año los maneja js/main.js.
   1. Reseñas (data/resenas.json, se edita a mano)
   2. Animación suave de los bloques al entrar en pantalla
   3. Carrusel de trabajos
   4. Preguntas frecuentes
   5. Cinta de marcas
   6. Google Analytics: evento "whatsapp_click"
   ========================================================= */
(function () {
  "use strict";

  function leerJSON(ruta) {
    return fetch(ruta, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(ruta + ": " + r.status);
      return r.json();
    });
  }

  /* ---------- 1. Reseñas ----------
     La página ya trae las reseñas escritas (para que nada salte al cargar).
     Aquí se vuelven a leer de data/resenas.json por si se editó el archivo. */
  // Misma tarjeta "estilo Google" que trae la página: inicial en un círculo de color,
  // nombre, "Reseña en Google", la G de Google, estrellas y el texto tal cual.
  var COLORES = ["#1A73E8", "#D93025", "#188038", "#E37400", "#9334E6", "#00796B"];

  function crear(etiqueta, clase, texto) {
    var el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto != null) el.textContent = texto;
    return el;
  }

  function tarjetaResena(r, destacada) {
    var fig = crear("figure", "resena" + (destacada ? " resena--destacada" : ""));
    var cab = crear("figcaption", "resena__cab");
    var letras = Array.from(r.nombre);
    var suma = letras.reduce(function (s, c) { return s + c.charCodeAt(0); }, 0);
    var avatar = crear("span", "resena__avatar", letras[0].toUpperCase());
    avatar.style.background = COLORES[suma % COLORES.length];
    avatar.setAttribute("aria-hidden", "true");
    var quien = crear("span", "resena__quien");
    quien.appendChild(crear("strong", "", r.nombre));
    quien.appendChild(crear("span", "", "Reseña en Google"));
    cab.appendChild(avatar);
    cab.appendChild(quien);
    var g = document.querySelector(".logo-g");      // copia la G que ya está en la página
    if (g) cab.appendChild(g.cloneNode(true));
    var n = Math.max(1, Math.min(5, r.estrellas || 5));
    var est = crear("span", "estrellas", "★★★★★".slice(0, n));
    est.setAttribute("role", "img");
    est.setAttribute("aria-label", n + " de 5 estrellas");
    fig.appendChild(cab);
    fig.appendChild(est);
    fig.appendChild(crear("blockquote", "", r.texto));   // el texto se muestra tal cual
    return fig;
  }

  function enlaceValido(url) {
    return typeof url === "string" && /^https:\/\//.test(url);
  }

  function iniciarResenas() {
    var hayLugar = document.querySelector("[data-calificacion], [data-resena-destacada], [data-resenas]");
    if (!hayLugar) return;

    leerJSON("data/resenas.json").then(function (d) {
      var lista = Array.isArray(d.resenas) ? d.resenas.filter(function (r) { return r && r.texto && r.nombre; }) : [];

      // Calificación en la fila de confianza (se oculta si no hay dato)
      document.querySelectorAll("[data-calificacion]").forEach(function (el) {
        if (!d.calificacion) return;
        el.querySelector("[data-calificacion-valor]").textContent = d.calificacion;
        var total = el.querySelector("[data-total-resenas]");
        if (total && d.total_resenas) total.textContent = d.total_resenas;
        el.hidden = false;
      });

      // Reseña destacada (Inicio)
      var bloque = document.querySelector("[data-resena-destacada]");
      var destacada = lista.filter(function (r) { return r.destacada; })[0];
      if (bloque && destacada) {
        var lugar = bloque.querySelector("[data-resena-lugar]");
        lugar.textContent = "";                // reemplaza la copia escrita en la página
        lugar.appendChild(tarjetaResena(destacada, true));
        bloque.hidden = false;
      }

      // Todas las reseñas (Trabajos y reseñas)
      var cont = document.querySelector("[data-resenas]");
      if (cont && lista.length) {
        cont.textContent = "";                 // reemplaza la copia escrita en la página
        lista.forEach(function (r) { cont.appendChild(tarjetaResena(r, false)); });
        document.querySelector("[data-seccion-resenas]").hidden = false;
        var enlace = document.querySelector("[data-enlace-google]");
        if (enlace && enlaceValido(d.enlace_google)) {
          enlace.querySelector("a").href = d.enlace_google;
          enlace.hidden = false;
        }
      }
    }).catch(function (e) { console.warn("Reseñas no disponibles:", e.message); });
  }

  var reducir = window.matchMedia("(prefers-reduced-motion: reduce)");

  /* ---------- 2. Bloques que aparecen al entrar en pantalla ---------- */
  function iniciarAparece() {
    var bloques = document.querySelectorAll(".aparece");
    if (reducir.matches || !("IntersectionObserver" in window)) {
      bloques.forEach(function (b) { b.classList.add("is-visible"); });
      return;
    }
    var obs = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("is-visible"); obs.unobserve(e.target); }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -30px 0px" });
    bloques.forEach(function (b) { obs.observe(b); });
  }

  /* ---------- 3. Carrusel de trabajos (solo en Trabajos y reseñas) ----------
     Se desliza con el dedo; además tiene flechas, puntos y avanza solo cada 5 s.
     Se detiene si la persona lo toca, pasa el mouse o lo enfoca con el teclado. */
  function iniciarCarrusel() {
    var caja = document.querySelector("[data-carrusel]");
    if (!caja) return;
    var pista = caja.querySelector("[data-carrusel-pista]");
    var fotos = Array.prototype.slice.call(pista.children);
    var zonaPuntos = document.querySelector("[data-carrusel-puntos]");
    var detenido = false, enPausa = false, visible = false, reloj = null;

    function porVista() { return Math.max(1, Math.round(pista.clientWidth / fotos[0].clientWidth)); }
    function actual() { return Math.round(pista.scrollLeft / (fotos[0].clientWidth + 16)); }
    function ir(i) {
      var ultimo = fotos.length - porVista();
      if (i > ultimo) i = 0;
      if (i < 0) i = ultimo;
      pista.scrollTo({ left: fotos[i].offsetLeft - pista.offsetLeft, behavior: reducir.matches ? "auto" : "smooth" });
    }

    var puntos = fotos.map(function (f, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("aria-label", "Ver foto " + (i + 1) + " de " + fotos.length);
      b.addEventListener("click", function () { detenido = true; ir(i); });
      zonaPuntos.appendChild(b);
      return b;
    });
    function marcar() {
      var a = actual();
      puntos.forEach(function (b, i) { b.setAttribute("aria-current", i === a ? "true" : "false"); });
    }
    pista.addEventListener("scroll", function () { window.requestAnimationFrame(marcar); }, { passive: true });
    marcar();

    caja.querySelector("[data-carrusel-ant]").addEventListener("click", function () { detenido = true; ir(actual() - 1); });
    caja.querySelector("[data-carrusel-sig]").addEventListener("click", function () { detenido = true; ir(actual() + 1); });
    pista.addEventListener("pointerdown", function () { detenido = true; });
    caja.addEventListener("mouseenter", function () { enPausa = true; });
    caja.addEventListener("mouseleave", function () { enPausa = false; });
    caja.addEventListener("focusin", function () { enPausa = true; });
    caja.addEventListener("focusout", function () { enPausa = false; });

    if (reducir.matches) return;               // sin avance automático si la persona prefiere menos movimiento
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }, { threshold: 0.5 }).observe(caja);
    } else { visible = true; }
    reloj = window.setInterval(function () {
      if (detenido) { window.clearInterval(reloj); return; }
      if (visible && !enPausa && !document.hidden) ir(actual() + 1);
    }, 5000);
  }

  /* ---------- 4. Preguntas frecuentes: botón "Cerrar todas" ---------- */
  function iniciarPreguntas() {
    document.querySelectorAll("[data-preguntas]").forEach(function (caja) {
      var boton = caja.querySelector("[data-cerrar-todas]");
      if (!boton) return;
      var detalles = caja.querySelectorAll("details");
      boton.addEventListener("click", function () {
        detalles.forEach(function (d) { d.open = false; });
      });
    });
  }

  /* ---------- 5. Cinta de marcas (Inicio y Hogar) ----------
     Repite los logos para que avance sin cortes: cada mitad de la cinta debe
     ser al menos tan ancha como la pantalla (si hay pocas marcas, se repiten
     más veces). Las copias se ocultan a los lectores de pantalla. La velocidad
     es siempre la misma (45 px por segundo). Si la persona prefiere menos
     movimiento, queda quieta. */
  function iniciarMarcas() {
    var cinta = document.querySelector(".marcas__cinta");
    if (!cinta || reducir.matches) return;
    var originales = Array.prototype.slice.call(cinta.children);
    cinta.classList.add("is-animada");
    var ancho = cinta.scrollWidth;                       // ancho de una vuelta de logos
    var pantalla = cinta.parentElement.clientWidth;
    var veces = ancho > 0 ? Math.max(1, Math.ceil(pantalla / ancho)) : 1;
    for (var i = 1; i < veces * 2; i++) {
      originales.forEach(function (li) {
        var copia = li.cloneNode(true);
        copia.setAttribute("aria-hidden", "true");
        copia.querySelectorAll("img").forEach(function (img) { img.alt = ""; });
        cinta.appendChild(copia);
      });
    }
    if (ancho > 0) cinta.style.animationDuration = Math.round(ancho * veces / 45) + "s";
  }

  /* ---------- 6. Google Analytics: evento "whatsapp_click" ----------
     Cada vez que alguien toca un enlace a WhatsApp (wa.me o api.whatsapp.com)
     se envía el evento con dos datos:
       - pagina: "inicio", "hogar", "comercio"…
       - ubicacion_boton: "menu", "principal", "banda", "cierre", "pie_redes",
         "pie_contacto" o "flotante".
     El evento sale con "beacon": el navegador lo entrega aunque WhatsApp ya se
     esté abriendo. Si algún enlace abriera WhatsApp en la MISMA pestaña, se
     espera a que Google confirme (máximo 1 s) antes de salir de la página. */
  function nombrePagina() {
    var archivo = location.pathname.split("/").pop().replace(/\.html$/, "");
    return archivo === "" || archivo === "index" ? "inicio" : archivo;
  }

  function ubicacionBoton(a) {
    if (a.dataset.waUbicacion) return a.dataset.waUbicacion;
    if (a.classList.contains("wa-flotante")) return "flotante";
    if (a.closest(".cab")) return "menu";
    if (a.closest(".portada")) return "principal";
    if (a.closest(".pie__redes")) return "pie_redes";
    if (a.closest(".pie")) return "pie_contacto";
    if (a.closest(".seccion--azul")) return "cierre";
    if (a.closest(".seccion--oscura")) return "banda";
    return "otro";
  }

  function iniciarAnalitica() {
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("a[href]");
      if (!a || !/wa\.me|api\.whatsapp\.com/i.test(a.href)) return;
      if (typeof window.gtag !== "function") return;   // Analytics bloqueado: WhatsApp abre igual

      var datos = {
        pagina: nombrePagina(),
        ubicacion_boton: ubicacionBoton(a),
        transport_type: "beacon"
      };

      // Se abre en otra pestaña: esta página sigue viva y el evento sale solo.
      var otraPestana = a.target === "_blank";
      var conTeclas = e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0;
      if (otraPestana || conTeclas) {
        window.gtag("event", "whatsapp_click", datos);
        return;
      }

      // Misma pestaña: primero el evento, después WhatsApp.
      e.preventDefault();
      var destino = a.href;
      var listo = false;
      function abrir() { if (!listo) { listo = true; location.href = destino; } }
      datos.event_callback = abrir;
      window.gtag("event", "whatsapp_click", datos);
      setTimeout(abrir, 1000);
    }, true);
  }

  iniciarAnalitica();
  iniciarAparece();
  iniciarCarrusel();
  iniciarPreguntas();
  iniciarMarcas();
  iniciarResenas();
})();
