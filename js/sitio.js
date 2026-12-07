/* =========================================================
   Refrigeración RZ: funciones del SITIO PÚBLICO (ficha D-008)
   El menú, los íconos y el año los maneja js/main.js.
   1. Reseñas (data/resenas.json, se edita a mano)
   2. Animación suave de los bloques al entrar en pantalla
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
  function tarjetaResena(r, destacada) {
    var fig = document.createElement("figure");
    fig.className = "resena" + (destacada ? " resena--destacada" : "");
    var cita = document.createElement("blockquote");
    cita.textContent = r.texto;              // el texto se muestra tal cual
    var pie = document.createElement("figcaption");
    pie.textContent = r.nombre;
    var origen = document.createElement("span");
    origen.textContent = "Reseña en Google";
    pie.appendChild(origen);
    fig.appendChild(cita);
    fig.appendChild(pie);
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

  iniciarAparece();
  iniciarResenas();
})();
