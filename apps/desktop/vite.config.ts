import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import electron from "vite-plugin-electron/simple";
import path from "node:path";

// Native modules (better-sqlite3) and Electron's own module can't be bundled —
// they have to stay as real require()s resolved from node_modules at runtime.
const externalMainDeps = ["electron", "better-sqlite3"];

export default defineConfig({
  plugins: [
    react(),
    electron({
      main: {
        entry: "electron/main.ts",
        vite: {
          build: {
            outDir: "dist-electron",
            rollupOptions: { external: externalMainDeps },
          },
        },
      },
      preload: {
        input: path.join(__dirname, "electron/preload.ts"),
        vite: {
          build: {
            outDir: "dist-electron",
            rollupOptions: { external: externalMainDeps },
          },
        },
      },
      renderer: {},
    }),
  ],
  // The barcode reader's WebAssembly is bundled inline (packages/app/src/lib/barcode-reader.ts): file:// pages can't fetch it.
  assetsInclude: ["**/*.wasm"],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
