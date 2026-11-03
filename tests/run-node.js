// Ejecuta las pruebas con Node: node tests/run-node.js  (o: npm test)
import { correr } from "./rules.test.js";

const resultados = correr();
for (const r of resultados) {
  console.log((r.ok ? "  ✔ " : "  ✘ ") + r.nombre + (r.ok ? "" : "\n      " + r.error));
}
const fallidas = resultados.filter((r) => !r.ok).length;
console.log("\n" + (resultados.length - fallidas) + " de " + resultados.length + " pruebas pasaron.");
process.exitCode = fallidas ? 1 : 0;
