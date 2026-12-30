import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const playgroundRoot = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(playgroundRoot, "../..");

export default defineConfig({
  root: playgroundRoot,
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(playgroundRoot, "src"),
    },
  },
  optimizeDeps: {
    exclude: ["@exercism/prolog-test-runner"],
  },
  build: {
    outDir: path.resolve(workspaceRoot, ".test-dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: [
        path.resolve(playgroundRoot, "index.html"),
        path.resolve(playgroundRoot, "test/browser/index.html"),
      ],
    },
  },
});
