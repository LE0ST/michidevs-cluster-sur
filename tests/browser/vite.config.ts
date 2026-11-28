import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const pathFromHere = (path: string) => fileURLToPath(new URL(path, import.meta.url));
export default defineConfig(({ mode }) => ({
  root: pathFromHere("./site/"),
  base: mode === "pages" ? "/michidevs-cluster-sur/" : "/",
  worker: { format: "es" },
  build: {
    outDir: pathFromHere("../../dist/" + mode),
    emptyOutDir: false,
    rollupOptions: {
      input: {
        index: pathFromHere("./site/index.html"),
        production: pathFromHere("./site/production.html"),
      },
    },
  },
  plugins: [{
    name: "snapshot-del-banco-de-pruebas",
    generateBundle() {
      for (const file of ["manifest.json", "events.json", "reference.json"]) {
        this.emitFile({ type: "asset", fileName: "data/" + file, source: readFileSync(pathFromHere("../../data/" + file)) });
      }
    },
  }],
}));
