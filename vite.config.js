import { defineConfig } from "vite";

// base relative : fonctionne sous https://<compte>.github.io/<depot>/ comme en local.
export default defineConfig({
  base: "./",
  build: { chunkSizeWarningLimit: 1500 },
  test: { exclude: ["node_modules/**"] },
});
