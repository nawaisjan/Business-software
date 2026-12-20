import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { contentSecurityPolicy } from "../../scripts/content-security-policy";

/** The server the dev page talks to (apps/server, `pnpm --filter @business-suite/server dev`). */
const server = process.env.BS_SERVER_URL ?? "http://localhost:3000";
const proxy = Object.fromEntries(["/api", "/auth", "/scanner", "/health"].map((path) => [path, server]));

export default defineConfig({
  // WebAssembly only (the camera's barcode reader on browsers without one built in); JS eval stays blocked.
  plugins: [react(), contentSecurityPolicy({ scriptSources: ["'wasm-unsafe-eval'"] })],
  // The barcode reader's WebAssembly is bundled inline (packages/app/src/lib/barcode-reader.ts).
  assetsInclude: ["**/*.wasm"],
  server: { port: 5180, proxy },
  preview: { port: 5181, proxy },
});
