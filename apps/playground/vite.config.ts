import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ command }) => ({
  root,
  plugins: [react()],
  resolve: {
    alias: [
      ...(command === "serve"
        ? [
            {
              find: "@exercism/prolog-test-runner",
              replacement: path.resolve(
                root,
                "../../packages/prolog-test-runner/src/index.ts",
              ),
            },
          ]
        : []),
      { find: "@", replacement: path.resolve(root, "src") },
    ],
  },
}));
