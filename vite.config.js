import { defineConfig } from "vite";
import { readdirSync, readFileSync, writeFileSync, statSync, mkdirSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, relative } from "node:path";

// Génère dist/sw.js : pré-cache de tout le build (l'app démarre hors ligne) ; la version change quand un fichier change.
function offlineWorker() {
  let outDir = "dist";
  const walk = d => readdirSync(d).flatMap(f => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
  return {
    name: "kankre-offline", apply: "build",
    configResolved(c) { outDir = c.build.outDir; },
    closeBundle() {
      // page de test du moteur Local (T12) : moteur WASM de ~40 Mo copié tel quel, jamais pré-caché pour tout le monde
      mkdirSync(join(outDir, "lab/ort"), { recursive: true });
      for (const f of readdirSync("node_modules/onnxruntime-web/dist").filter(n => /^ort-wasm-simd-threaded.*\.(mjs|wasm)$/.test(n))) copyFileSync(join("node_modules/onnxruntime-web/dist", f), join(outDir, "lab/ort", f));
      const files = walk(outDir).map(f => relative(outDir, f).replaceAll("\\", "/")).filter(f => f !== "sw.js" && !f.startsWith("lab/")).sort();
      const h = createHash("sha256"); files.forEach(f => h.update(f).update(readFileSync(join(outDir, f))));
      const src = readFileSync("src/sw.template.js", "utf8").replace("__VERSION__", h.digest("hex").slice(0, 12)).replace("__FILES__", JSON.stringify(["./", ...files]));
      writeFileSync(join(outDir, "sw.js"), src);
    },
  };
}

// base relative : fonctionne sous https://<compte>.github.io/<depot>/ comme en local.
export default defineConfig({
  base: "./",
  plugins: [offlineWorker()],
  build: { chunkSizeWarningLimit: 1500, rollupOptions: { input: { main: "index.html", lab: "lab/local.html" } } },
  test: { exclude: ["node_modules/**"] },
});