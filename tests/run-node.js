// Ejecuta las pruebas con Node: node tests/run-node.js  (o: npm test)
import { correr as correrReglas } from "./rules.test.js";
import { correr as correrIngesta } from "./ingesta.test.js";

const grupos = [
  ["Reglas de alarma (js/portal/rules.js)", correrReglas()],
  ["Ingesta de lecturas (servidor/ingesta.js)", correrIngesta()]
];
let total = 0, fallidas = 0;
for (const [titulo, resultados] of grupos) {
  console.log("\n" + titulo);
  for (const r of resultados) {
    console.log((r.ok ? "  ✔ " : "  ✘ ") + r.nombre + (r.ok ? "" : "\n      " + r.error));
  }
  total += resultados.length;
  fallidas += resultados.filter((r) => !r.ok).length;
}
console.log("\n" + (total - fallidas) + " de " + total + " pruebas pasaron.");
process.exitCode = fallidas ? 1 : 0;
