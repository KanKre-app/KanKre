import { defineConfig } from "vite";
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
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
      const files = walk(outDir).map(f => relative(outDir, f).replaceAll("\\", "/")).filter(f => f !== "sw.js").sort();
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
  build: { chunkSizeWarningLimit: 1500 },
  test: { exclude: ["node_modules/**"], coverage: { provider: "v8", include: ["src/**"], reporter: ["text-summary", "lcov"] } },
});