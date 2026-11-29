/* =========================================================
   Refrigeración RZ — Abre el SIMULADOR VISUAL en esta PC
   Uso: doble clic en herramientas\abrir-simulador.cmd
        (o: node herramientas/servidor-simulador.mjs)

   Sirve el proyecto en http://127.0.0.1:5500 (la misma dirección que
   Live Server, así el simulador conserva la conexión y los tokens ya
   guardados) y abre el simulador en el navegador. El simulador envía
   las lecturas a Supabase por internet, como lo hará el ESP32.
   Si el puerto ya está ocupado (Live Server abierto), solo abre el
   navegador. Cierre esta ventana para detener el servidor.
   ========================================================= */
import http from "node:http";
import { readFile } from "node:fs/promises";
import { exec } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUERTO = 5500;
const URL_SIMULADOR = `http://127.0.0.1:${PUERTO}/simulador/index.html`;
const TIPOS = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png",
  ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json"
};

function abrirNavegador() {
  const orden = process.platform === "win32" ? `start "" "${URL_SIMULADOR}"` : process.platform === "darwin" ? `open "${URL_SIMULADOR}"` : `xdg-open "${URL_SIMULADOR}"`;
  exec(orden);
}

const servidor = http.createServer(async (req, res) => {
  let ruta;
  try { ruta = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { res.writeHead(400); return res.end(); }
  if (ruta.endsWith("/")) ruta += "index.html";
  const completa = path.resolve(RAIZ, "." + ruta);
  const tipo = TIPOS[path.extname(completa).toLowerCase()];
  if (!completa.startsWith(RAIZ) || !tipo) { res.writeHead(404); return res.end("No encontrado"); }
  try {
    const contenido = await readFile(completa);
    res.writeHead(200, { "Content-Type": tipo, "Cache-Control": "no-cache" });
    res.end(contenido);
  } catch {
    res.writeHead(404); res.end("No encontrado");
  }
});

servidor.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.log("El puerto " + PUERTO + " ya está en uso (Live Server u otra ventana del simulador). Se abre el navegador.");
    abrirNavegador();
    setTimeout(() => process.exit(0), 1500);
  } else {
    console.error(e);
    process.exit(1);
  }
});

servidor.listen(PUERTO, "127.0.0.1", () => {
  console.log("\n  Simulador de sensores · Refrigeración RZ");
  console.log("  " + URL_SIMULADOR);
  console.log("\n  Deje esta ventana abierta mientras use el simulador. Ciérrela para detenerlo.\n");
  abrirNavegador();
});
