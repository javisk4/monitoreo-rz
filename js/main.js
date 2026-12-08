/* =========================================================
   Refrigeración RZ — JavaScript principal (sin frameworks)
   1. Sprite de íconos SVG
   2. Menú hamburguesa
   3. Indicador "Abierto ahora / Cerrado" (hora de Costa Rica)
   4. Marcadores para fotos que todavía no existen
   5. Animaciones al hacer scroll
   6. Formulario de contacto → WhatsApp
   7. Año automático en el footer
   ========================================================= */
(function () {
  "use strict";

  /* ---------- Enlaces de los correos de cuenta ----------
     Si un enlace de activación o recuperación llega a otra página
     (por ejemplo a la portada), se lleva a crear-contrasena.html
     sin perder los datos del enlace. */
  var enlaceCuenta = /(^|[#&])(type=(invite|recovery|signup)|error_code=)/;
  if (enlaceCuenta.test(location.hash) && !/crear-contrasena\.html$/.test(location.pathname)) {
    location.replace("crear-contrasena.html" + location.hash);
    return;
  }

  /* ---------- Datos del negocio (un solo lugar para editarlos) ---------- */
  var WHATSAPP_NUMBER = "50671738080";
  var TIMEZONE = "America/Costa_Rica";

  // Horario por día de la semana (0 = domingo). Horas en formato 24 h.
  var SCHEDULE = {
    0: { open: 7, close: 19 },
    1: { open: 6, close: 20 },
    2: { open: 6, close: 20 },
    3: { open: 6, close: 20 },
    4: { open: 6, close: 20 },
    5: { open: 6, close: 20 },
    6: { open: 6, close: 20 }
  };

  /* =========================================================
     1. Sprite de íconos
     Se inyecta una sola vez y las páginas usan <use href="#i-...">.
     ========================================================= */
  var ICONS = {
    snow: '<path d="M2 12h20M12 2v20"/><path d="m20 16-4-4 4-4M4 8l4 4-4 4M16 4l-4 4-4-4M8 20l4-4 4 4"/>',
    thermo: '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
    mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
    home: '<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
    store: '<path d="M3 9h18l-1.6-5H4.6z"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/>',
    chev: '<path d="m6 9 6 6 6-6"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    report: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
    calendar: '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
    drop: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5S5 13 5 15a7 7 0 0 0 7 7z"/>',
    sound: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/>',
    zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
    gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    arrow: '<path d="M5 12h14M12 5l7 7-7 7"/>',
    // Sitio público: sectores y equipos
    cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
    utensils: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
    cake: '<path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8"/><path d="M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1"/><path d="M2 21h20"/><path d="M7 8v3M12 8v3M17 8v3"/>',
    icecream: '<path d="m7 11 4.08 10.35a1 1 0 0 0 1.84 0L17 11"/><path d="M17 7A5 5 0 0 0 7 7"/><path d="M17 7a2 2 0 0 1 0 4H7a2 2 0 0 1 0-4"/>',
    fridge: '<path d="M5 6a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2Z"/><path d="M5 10h14M15 7v6"/>',
    truck: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
    // Portal de clientes
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
    wifioff: '<path d="M12 20h.01M8.5 16.43a5 5 0 0 1 7 0M2 8.82a15 15 0 0 1 4.17-2.65M10.66 5c4.01-.36 8.14.9 11.34 3.76M16.85 11.25a10 10 0 0 1 2.22 1.68M5 13a10 10 0 0 1 5.24-2.76"/><path d="m2 2 20 20"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
    printer: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    chart: '<path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/>',
    mute: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6M16 9l6 6"/>',
    play: '<path d="m6 3 14 9-14 9z"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 15.5-6.3L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.3L3 16M3 21v-5h5"/>',
    door: '<path d="M13 4h3a2 2 0 0 1 2 2v14M2 20h3M13 20h9M10 12v.01"/><path d="M13 4.56v16.24a1 1 0 0 1-1.24.97L5 20V5.56a2 2 0 0 1 1.51-1.94l4-1A2 2 0 0 1 13 4.56z"/>',
    facebook: '<path d="M14 8h3V4h-3a5 5 0 0 0-5 5v3H6v4h3v6h4v-6h3l1-4h-4V9a1 1 0 0 1 1-1z"/>',
    whatsapp: '<path fill="currentColor" stroke="none" d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.08-.3-.15-1.26-.47-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.07c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.7.63.71.22 1.36.19 1.87.12.57-.09 1.76-.72 2-1.41.25-.7.25-1.29.18-1.42-.08-.12-.28-.2-.57-.34m-5.42 7.4h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.89-9.88 2.64 0 5.12 1.03 6.99 2.9a9.83 9.83 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.89 9.88m8.41-18.3A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.88 11.88 0 0 0 5.69 1.45h.01c6.55 0 11.89-5.34 11.89-11.89a11.82 11.82 0 0 0-3.48-8.41z"/>'
  };

  function injectIcons() {
    var symbols = Object.keys(ICONS).map(function (name) {
      return '<symbol id="i-' + name + '" viewBox="0 0 24 24">' + ICONS[name] + "</symbol>";
    }).join("");
    var holder = document.createElement("div");
    holder.setAttribute("aria-hidden", "true");
    holder.style.display = "none";
    holder.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg">' + symbols + "</svg>";
    document.body.insertBefore(holder, document.body.firstChild);
  }

  /* =========================================================
     2. Menú hamburguesa (móvil)
     ========================================================= */
  function initNav() {
    var toggle = document.querySelector(".nav-toggle");
    var nav = document.getElementById("site-nav");
    if (!toggle || !nav) return;

    function setOpen(open) {
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Cerrar menú" : "Abrir menú");
      nav.classList.toggle("is-open", open);
    }

    toggle.addEventListener("click", function () {
      setOpen(toggle.getAttribute("aria-expanded") !== "true");
    });

    // Cerrar con Escape y devolver el foco al botón
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("is-open")) {
        setOpen(false);
        toggle.focus();
      }
    });

    // Cerrar al elegir un enlace (útil para anclas en la misma página)
    nav.addEventListener("click", function (e) {
      if (e.target.closest("a")) setOpen(false);
    });
  }

  /* =========================================================
     3. Indicador de horario con la hora de Costa Rica
     ========================================================= */
  var DAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  // Devuelve día (0-6) y minutos desde medianoche en Costa Rica,
  // sin importar la zona horaria del teléfono del visitante.
  function costaRicaNow() {
    var parts = new Intl.DateTimeFormat("en-US", {
      timeZone: TIMEZONE,
      weekday: "short",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23"
    }).formatToParts(new Date());

    var out = {};
    parts.forEach(function (p) { out[p.type] = p.value; });
    var hour = parseInt(out.hour, 10) % 24;
    return { day: DAY_INDEX[out.weekday], minutes: hour * 60 + parseInt(out.minute, 10) };
  }

  // 6 → "6:00 a. m.", 20 → "8:00 p. m."
  function formatHour(h) {
    var suffix = h < 12 ? "a. m." : "p. m.";
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ":00 " + suffix;
  }

  function getStatus() {
    var now = costaRicaNow();
    var today = SCHEDULE[now.day];
    var openMin = today.open * 60;
    var closeMin = today.close * 60;

    if (now.minutes >= openMin && now.minutes < closeMin) {
      return {
        open: true,
        label: "Abierto ahora",
        // formatHour ya termina en "m.", por eso no se agrega otro punto
        note: "Atendemos hoy hasta las " + formatHour(today.close) + " Escríbenos por WhatsApp y coordinamos tu visita."
      };
    }

    // Cerrado: calcular la próxima apertura
    var when;
    if (now.minutes < openMin) {
      when = "hoy a las " + formatHour(today.open);
    } else {
      var next = SCHEDULE[(now.day + 1) % 7];
      when = "mañana a las " + formatHour(next.open);
    }
    return {
      open: false,
      label: "Cerrado ahora",
      note: "Escríbenos igual por WhatsApp: te respondemos a primera hora, " + when
    };
  }

  function renderStatus() {
    var status = getStatus();

    document.querySelectorAll("[data-open-status]").forEach(function (el) {
      el.textContent = status.label;
      el.classList.toggle("is-open", status.open);
      el.classList.toggle("is-closed", !status.open);
    });

    document.querySelectorAll("[data-open-note]").forEach(function (el) {
      el.textContent = status.note;
    });

    // Resalta la fila de hoy en las tablas de horario
    var today = costaRicaNow().day;
    document.querySelectorAll(".hours [data-days]").forEach(function (row) {
      var days = row.getAttribute("data-days").split(",").map(Number);
      row.classList.toggle("is-today", days.indexOf(today) !== -1);
    });
  }

  function initStatus() {
    if (!document.querySelector("[data-open-status], [data-open-note], .hours")) return;
    renderStatus();
    setInterval(renderStatus, 60 * 1000); // actualizar cada minuto
  }

  /* =========================================================
     4. Fotos pendientes
     Si una imagen con data-placeholder no carga, se reemplaza por
     un recuadro que indica qué foto va en ese lugar.
     ========================================================= */
  function toPlaceholder(img) {
    var box = document.createElement("div");
    box.className = "img-placeholder";
    box.setAttribute("role", "img");
    box.setAttribute("aria-label", img.alt);
    box.innerHTML =
      '<svg class="icon icon--lg" aria-hidden="true"><use href="#i-camera"></use></svg>' +
      "<strong>Foto pendiente</strong>" +
      "<span></span>" +
      "<small></small>";
    box.querySelector("span").textContent = img.getAttribute("data-placeholder");
    box.querySelector("small").textContent = img.getAttribute("src");
    img.replaceWith(box);
  }

  function initPlaceholders() {
    document.querySelectorAll("img[data-placeholder]").forEach(function (img) {
      // La imagen pudo fallar antes de que este script se ejecutara
      if (img.complete && img.naturalWidth === 0) {
        toPlaceholder(img);
      } else {
        img.addEventListener("error", function () { toPlaceholder(img); }, { once: true });
      }
    });
  }

  /* =========================================================
     5. Animaciones suaves al hacer scroll
     ========================================================= */
  function initReveal() {
    var items = document.querySelectorAll(".reveal");
    var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduce || !("IntersectionObserver" in window)) {
      items.forEach(function (el) { el.classList.add("is-visible"); });
      return;
    }

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });

    items.forEach(function (el) { observer.observe(el); });
  }

  /* =========================================================
     6. Formulario de contacto → mensaje prellenado de WhatsApp
     No usa servidor: arma el texto y abre wa.me.
     ========================================================= */
  function initContactForm() {
    var form = document.getElementById("contact-form");
    if (!form) return;
    var statusEl = document.getElementById("form-status");

    function fieldValue(name) {
      var el = form.elements[name];
      return el ? String(el.value || "").trim() : "";
    }

    function showError(input, message) {
      var errorEl = document.getElementById(input.getAttribute("aria-describedby").split(" ").pop());
      input.setAttribute("aria-invalid", message ? "true" : "false");
      if (errorEl) errorEl.textContent = message || "";
    }

    function validate() {
      var firstInvalid = null;
      form.querySelectorAll("[data-validate]").forEach(function (input) {
        var message = "";
        if (input.validity.valueMissing) message = input.getAttribute("data-msg-required");
        else if (input.validity.patternMismatch) message = input.getAttribute("data-msg-pattern");
        showError(input, message);
        if (message && !firstInvalid) firstInvalid = input;
      });

      // Grupo de radio "tipo de cliente"
      var tipoError = document.getElementById("tipo-error");
      var tipoGroup = form.querySelector('[name="tipo"]');
      if (!fieldValue("tipo")) {
        tipoError.textContent = "Elige si el equipo es de tu hogar o de tu comercio.";
        if (!firstInvalid) firstInvalid = tipoGroup;
      } else {
        tipoError.textContent = "";
      }
      return firstInvalid;
    }

    // Limpia el error de un campo en cuanto se corrige
    form.addEventListener("input", function (e) {
      if (e.target.matches("[data-validate]") && e.target.getAttribute("aria-invalid") === "true") {
        if (e.target.checkValidity()) showError(e.target, "");
      }
      if (e.target.name === "tipo") document.getElementById("tipo-error").textContent = "";
    });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      statusEl.className = "form-status";
      statusEl.textContent = "";

      var firstInvalid = validate();
      if (firstInvalid) {
        statusEl.classList.add("is-error");
        statusEl.textContent = "Revisa los campos marcados para poder armar tu mensaje.";
        firstInvalid.focus();
        return;
      }

      var lines = [
        "Hola, quiero agendar una visita de diagnóstico.",
        "",
        "• Nombre: " + fieldValue("nombre"),
        "• Teléfono: " + fieldValue("telefono"),
        "• Zona: " + fieldValue("zona"),
        "• Tipo de cliente: " + fieldValue("tipo"),
        "• Equipo: " + fieldValue("equipo"),
        "• Síntoma: " + fieldValue("sintoma")
      ];
      if (fieldValue("detalle")) lines.push("• Detalle: " + fieldValue("detalle"));
      if (fieldValue("origen")) lines.push("• ¿Cómo nos conociste?: " + fieldValue("origen"));

      var url = "https://wa.me/" + WHATSAPP_NUMBER + "?text=" + encodeURIComponent(lines.join("\n"));

      // Abre WhatsApp en otra pestaña; si el navegador lo bloquea, navega directo
      // (sin "noopener" en los features: con él window.open siempre devuelve null)
      var win = window.open(url, "_blank");
      if (win) win.opener = null;
      else window.location.href = url;

      statusEl.classList.add("is-ok");
      statusEl.textContent = "Listo. Abrimos WhatsApp con tu mensaje: solo tienes que tocar «Enviar».";
    });
  }

  /* =========================================================
     Acordeón: si la URL apunta a una tarjeta (servicios.html#no-enfria),
     se abre automáticamente.
     ========================================================= */
  function openHashTarget() {
    if (!location.hash) return;
    var target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target && target.tagName === "DETAILS") target.open = true;
  }

  /* =========================================================
     7. Año automático
     ========================================================= */
  function initYear() {
    document.querySelectorAll("[data-year]").forEach(function (el) {
      el.textContent = new Date().getFullYear();
    });
  }

  /* =========================================================
     Portal: los módulos de JavaScript no cargan con doble clic
     (file://). Se muestra un aviso para abrirlo con Live Server.
     ========================================================= */
  function initFileNotice() {
    if (location.protocol !== "file:") return;
    document.querySelectorAll("[data-aviso-file]").forEach(function (el) { el.hidden = false; });
  }

  /* ---------- Arranque ---------- */
  injectIcons();
  initFileNotice();
  initNav();
  initStatus();
  initPlaceholders();
  initReveal();
  initContactForm();
  openHashTarget();
  window.addEventListener("hashchange", openHashTarget);
  initYear();
})();
