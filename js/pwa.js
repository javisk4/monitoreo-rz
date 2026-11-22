/* Refrigeración RZ — Registro de la app (PWA) y botón «Instalar app».
   Chrome solo ofrece instalar si la página se abre con HTTPS (o en localhost). */
(function () {
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function (e) { console.warn("Service worker:", e); });
    });
  }

  var aviso = null;
  function botones() { return document.querySelectorAll("[data-instalar]"); }
  function mostrar(si) { botones().forEach(function (b) { b.hidden = !si; }); }

  // Chrome avisa que la app se puede instalar: se muestra el botón
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    aviso = e;
    mostrar(true);
  });
  window.addEventListener("appinstalled", function () { aviso = null; mostrar(false); });

  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-instalar]");
    if (!b || !aviso) return;
    aviso.prompt();
    aviso.userChoice.finally(function () { aviso = null; mostrar(false); });
  });
})();
