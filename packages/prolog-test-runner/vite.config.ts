import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root,
  base: "./",
  worker: {
    format: "es",
  },
  build: {
    outDir: path.resolve(root, "dist"),
    emptyOutDir: true,
    lib: {
      entry: path.resolve(root, "src/index.ts"),
      formats: ["es"],
      fileName: "index",
    },
  },
});
