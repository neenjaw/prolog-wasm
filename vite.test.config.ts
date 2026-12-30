import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root,
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
    },
  },
  build: {
    outDir: path.resolve(root, ".test-dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: [
        path.resolve(root, "index.html"),
        path.resolve(root, "test/browser/index.html"),
      ],
    },
  },
});
