// =========================================================
// Refrigeración RZ: optimizar las fotos del sitio (ficha D-008)
// Uso:  npm.cmd run imagenes
//
// Toma las fotos de imagenes/originales/ y crea en imagenes/optimizadas/
// versiones WebP livianas de 480, 960, 1600 (y 2400) px de ancho (calidad 80).
//   banco/        fotos de bancos gratuitos (Unsplash y Pexels): fondos y fotos de las páginas
//   principales/  fotos reales de RZ: van en el carrusel de "Trabajos y reseñas"
// Si una foto todavía no está, crea un marcador gris con su nombre,
// para que la página funcione mientras tanto.
// Avisa si una foto es más pequeña que el mínimo recomendado.
// =========================================================
import { existsSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { join, dirname, parse } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const ORIG = join(RAIZ, "imagenes", "originales");
const OPT = join(RAIZ, "imagenes", "optimizadas");
const CALIDAD = 80;

// Formas: f = fondo de la parte de arriba (2:1), h = horizontal 3:2, v = vertical 3:4,
//         c = carrusel 4:3 (la foto entera, sin recortar, con borde azul marino)
const FORMA = { f: [2400, 1200], h: [1600, 1067], v: [1200, 1600], c: [1600, 1200] };
const ANCHOS = [480, 960, 1600, 2400];

// Fotos de banco elegidas por RZ el 2026-12-07 (carpeta banco/): nombre, mínimo y forma
const BANCO = [
  ["fondo-inicio", 1600, "f"],
  ["fondo-hogar", 1600, "f"],
  ["fondo-comercio", 1600, "f"],
  ["fondo-monitoreo", 1600, "f"],
  ["fondo-como", 1600, "f"],
  ["fondo-trabajos", 1600, "f"],
  ["banco-congelador", 1600, "h"],
  ["banco-cocina-comercial", 1600, "h"],
  ["banco-multimetro", 1200, "v"],
  ["banco-tecnico", 1200, "v"]
];
// Fotos reales de RZ para el carrusel (carpeta principales/). Salen como "trabajo-<nombre>".
const CARRUSEL = [
  "condensador-antes", "condensador-despues", "diagnostico-medicion", "herramientas-ordenadas",
  "refri-moderna-cocina", "camara-comercial", "vitrina-comercio", "congelador-comercial"
];
// Esta foto también se usa para compartir en redes (Open Graph)
const FOTO_REDES = "fondo-inicio";

const avisos = [];
mkdirSync(OPT, { recursive: true });

// Busca el original con cualquier extensión común (.jpg, .jpeg, .png, .webp, .heic)
function buscar(carpeta, nombre) {
  if (!existsSync(carpeta)) return null;
  const f = readdirSync(carpeta).find((a) => parse(a).name.toLowerCase() === nombre.toLowerCase()
    && /\.(jpe?g|png|webp|heic|heif|tiff?)$/i.test(a));
  return f ? join(carpeta, f) : null;
}

function marcador(nombre, w, h) {
  const t = Math.round(w / 22);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <rect width="100%" height="100%" fill="#ECEFF4"/>
    <text x="50%" y="47%" text-anchor="middle" font-family="Arial, sans-serif" font-size="${t}" fill="#6B7280">${nombre}</text>
    <text x="50%" y="${47 + (t / h) * 100 * 1.6}%" text-anchor="middle" font-family="Arial, sans-serif" font-size="${Math.round(t * .7)}" fill="#9AA3B2">Foto pendiente</text>
  </svg>`);
}

async function procesar(origen, nombre, forma, minimo, destino) {
  const [w, h] = FORMA[forma];
  let base;
  if (origen) {
    const meta = await sharp(origen).metadata();
    const ancho = meta.orientation >= 5 ? meta.height : meta.width;
    if (minimo && ancho < minimo) avisos.push(`  ⚠ ${parse(origen).base}: mide ${ancho} px de ancho; se recomienda al menos ${minimo} px.`);
    base = sharp(origen).rotate().flatten({ background: "#ffffff" }); // respeta la orientación del celular; PNG sin transparencia
  } else {
    base = sharp(marcador(nombre + ".jpg", w, h));
  }
  // Borra las versiones anteriores de esta foto (por si cambió de forma o de tamaño)
  for (const f of readdirSync(destino)) {
    if (new RegExp("^" + nombre.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "-\\d+\\.webp$").test(f)) unlinkSync(join(destino, f));
  }
  const img = forma === "c"
    ? await base.resize(w, h, { fit: "contain", background: "#1B2A4A" }).toBuffer()
    : await base.resize(w, h, { fit: "cover", position: "attention" }).toBuffer();
  for (const a of ANCHOS.filter((x) => x <= w)) {
    await sharp(img).resize(a).webp({ quality: CALIDAD }).toFile(join(destino, `${nombre}-${a}.webp`));
  }
  return img;
}

const TRABAJOS = CARRUSEL.map((n) => ["trabajo-" + n, 800, "c", "principales", n]);
const TODAS = [...BANCO.map((b) => [...b, "banco", b[0]]), ...TRABAJOS];
let reales = 0;
for (const [nombre, minimo, forma, carpeta, original] of TODAS) {
  const origen = buscar(join(ORIG, carpeta), original);
  if (origen) reales++;
  const img = await procesar(origen, nombre, forma, minimo, OPT);
  if (nombre === FOTO_REDES) {
    // Imagen para compartir en redes (Open Graph): 1200 × 630, JPG
    await sharp(img).resize(1200, 630, { fit: "cover", position: "attention" }).jpeg({ quality: 82 })
      .toFile(join(OPT, "og-refrigeracion-rz.jpg"));
  }
  console.log(`${origen ? "✓ foto   " : "· marcador"} ${nombre}`);
}

console.log(`\nListo: ${reales} de ${TODAS.length} fotos.`);
if (avisos.length) console.log("\nRevisar:\n" + avisos.join("\n"));
