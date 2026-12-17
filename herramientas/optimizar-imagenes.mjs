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
//         s = cuadrada 1:1 (foto redonda o con esquinas recortadas),
//         c = carrusel 4:3 (la foto entera, sin recortar, con borde azul marino)
//         p = parte derecha de la portada (casi cuadrada, sin agrandar)
const FORMA = { f: [2400, 1200], h: [1600, 1067], v: [1200, 1600], s: [1200, 1200], c: [1600, 1200], p: [740, 720] };
const ANCHOS = [480, 960, 1600, 2400];

// Fotos de banco elegidas por RZ el 2026-12-07 y 2026-12-08 (carpeta banco/): nombre, mínimo y forma
const BANCO = [
  ["fondo-inicio", 1600, "f"],
  ["fondo-hogar", 1600, "f"],
  ["fondo-comercio", 1600, "f"],
  ["fondo-monitoreo", 1600, "f"],
  ["fondo-como", 1600, "f"],
  ["fondo-trabajos", 1600, "f"],
  ["banco-congelador", 1600, "h"],
  ["banco-cocina-comercial", 1600, "h"],
  ["foto-cuarto-frio", 1425, "h"],   // RZ, 2026-12-09: solo la parte de arriba, sin textos ni logo
  ["banco-multimetro", 1200, "v"],
  ["banco-tecnico", 1200, "v"],
  // Fotos que entregó RZ el 2026-12-08 (Pexels, carpeta "fotos" del escritorio)
  ["foto-refri-abierta", 1200, "h"],
  ["foto-tienda-bebidas", 1200, "h"],
  ["foto-botellas", 1200, "h"],
  ["foto-vitrina-panaderia", 1200, "h"],
  ["foto-puerta-cuarto-frio", 941, "s"],   // RZ, 2026-12-09: técnico revisando el empaque de la puerta
  ["foto-equipos-cocina", 930, "v"],   // RZ, 2026-12-09: equipos comerciales en una cocina
  ["foto-refri-cocina-casa", 1125, "v"],   // RZ, 2026-12-09: refrigeradora en la cocina de una casa
  ["foto-tarjeta-hogar", 1200, "h"],      // Inicio, tarjeta Hogar (Pexels, Radis; misma foto que foto-cocina-casa)
  ["foto-tarjeta-comercio", 1200, "h"],   // Inicio, tarjeta Comercio (RZ, 2026-12: exhibidor de 3 puertas)
  ["foto-tarjeta-monitoreo", 1200, "h"],  // Inicio, tarjeta Monitoreo (RZ, 2026-12-09: computadora y celular, sin el logo grande)
  ["foto-plan-reporte", 960, "s"],        // Comercio, foto redonda del plan preventivo (RZ, 2026-12-09)
  ["foto-zonas-gam", 1200, "s"],          // Inicio, bloque "A domicilio" (RZ, 2026-12-09: Cartago, Heredia y San José; se muestra entera)
  ["foto-chef-vitrina", 1200, "s"],
  ["foto-refri-alacena", 1200, "v"],
  ["foto-refri-madera", 1200, "s"],
  ["foto-cocina-casa", 1200, "h"],
  ["foto-vinos", 1200, "h"],
  // Cambios pedidos por RZ el 2026-12-08 (comentarios.pdf)
  ["portada-equipos", 700, "p"],          // parte derecha de la portada de Facebook, sin textos
  ["foto-domicilio-carro", 1000, "s"],    // carro de RZ con su rotulación (RZ, 2026-12-09), para "Cobertura"
  ["foto-hogar-refri", 1200, "h"],        // la refrigeradora de la cocina, sin el resto
  ["foto-manometros", 600, "h"]           // manómetros en uso (Cómo trabajamos, paso 2)
];
// Fotos donde el recorte automático no acierta: se recortan por el centro
const RECORTE_CENTRO = ["fondo-como"];
// Recortes a mano (en píxeles de la foto original): qué parte de la foto se usa
const RECORTE_MANUAL = {
  "portada-equipos": { left: 900, top: 0, width: 740, height: 720 },
  "foto-domicilio-carro": { left: 0, top: 200, width: 1888, height: 1888 },
  "foto-hogar-refri": { left: 0, top: 720, width: 4380, height: 2920 },
  "foto-refri-alacena": { left: 1063, top: 1600, width: 2475, height: 3300 },
  "fondo-comercio": { left: 0, top: 1500, width: 2964, height: 1482 },
  "foto-manometros": { left: 0, top: 120, width: 1000, height: 667 },   // RZ, 2026-12-13: manómetro digital en un compresor
  "foto-cuarto-frio": { left: 560, top: 0, width: 1425, height: 950 },
  "foto-puerta-cuarto-frio": { left: 320, top: 0, width: 941, height: 941 },
  "foto-equipos-cocina": { left: 40, top: 160, width: 930, height: 1240 },
  "foto-refri-cocina-casa": { left: 150, top: 0, width: 1125, height: 1500 },
  "foto-tarjeta-hogar": { left: 0, top: 900, width: 2342, height: 1561 },
  "foto-tarjeta-comercio": { left: 0, top: 370, width: 1200, height: 800 },   // RZ, 2026-12: exhibidor de 3 puertas con verduras
  "foto-tarjeta-monitoreo": { left: 0, top: 470, width: 2048, height: 1365 },
  "foto-plan-reporte": { left: 280, top: 0, width: 960, height: 960 }
};
// Fotos reales de RZ para el carrusel (carpeta principales/). Salen como "trabajo-<nombre>".
const CARRUSEL = [
  "condensador-antes", "condensador-despues", "diagnostico-medicion", "herramientas-ordenadas",
  "refri-moderna-cocina", "camara-comercial", "vitrina-comercio", "congelador-comercial"
];
// La portada de Facebook completa también se usa para compartir en redes (Open Graph)
const FOTO_REDES = "portada-facebook";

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
  let [w, h] = FORMA[forma];
  let base;
  if (origen) {
    const meta = await sharp(origen).metadata();
    const ancho = meta.orientation >= 5 ? meta.height : meta.width;
    if (minimo && ancho < minimo) avisos.push(`  ⚠ ${parse(origen).base}: mide ${ancho} px de ancho; se recomienda al menos ${minimo} px.`);
    base = sharp(origen).rotate().flatten({ background: "#ffffff" }); // respeta la orientación del celular; PNG sin transparencia
    const r = RECORTE_MANUAL[nombre];
    if (r) {
      base = sharp(await base.extract(r).toBuffer());
      // Si el recorte es más chico que el tamaño de salida, no se agranda (se vería borroso)
      if (r.width < w) { h = Math.round(h * r.width / w); w = r.width; }
    }
  } else {
    base = sharp(marcador(nombre + ".jpg", w, h));
  }
  // Borra las versiones anteriores de esta foto (por si cambió de forma o de tamaño)
  for (const f of readdirSync(destino)) {
    if (new RegExp("^" + nombre.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "-\\d+\\.webp$").test(f)) unlinkSync(join(destino, f));
  }
  const img = forma === "c"
    ? await base.resize(w, h, { fit: "contain", background: "#1B2A4A" }).toBuffer()
    : await base.resize(w, h, { fit: "cover", position: RECORTE_CENTRO.includes(nombre) ? "centre" : "attention" }).toBuffer();
  for (const a of ANCHOS.filter((x) => x < w).concat(w)) {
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
  await procesar(origen, nombre, forma, minimo, OPT);
  console.log(`${origen ? "✓ foto   " : "· marcador"} ${nombre}`);
}

// Imagen para compartir en redes (Open Graph): 1200 × 630, JPG
const redes = buscar(join(ORIG, "banco"), FOTO_REDES);
if (redes) {
  await sharp(redes).flatten({ background: "#ffffff" }).resize(1200, 630, { fit: "cover", position: "centre" })
    .jpeg({ quality: 82 }).toFile(join(OPT, "og-refrigeracion-rz.jpg"));
  console.log("✓ imagen para compartir en redes (og-refrigeracion-rz.jpg)");
}

console.log(`\nListo: ${reales} de ${TODAS.length} fotos.`);
if (avisos.length) console.log("\nRevisar:\n" + avisos.join("\n"));
