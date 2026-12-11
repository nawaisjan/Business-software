import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** The server the dev page talks to (apps/server, `pnpm --filter @business-suite/server dev`). */
const server = process.env.BS_SERVER_URL ?? "http://localhost:3000";
const proxy = Object.fromEntries(["/api", "/auth", "/scanner", "/health"].map((path) => [path, server]));

/**
 * The built page may only run its own scripts and talk to its own origin (the server sits behind
 * the same address), so an injected script can't load code or send the device token elsewhere.
 * Dev mode is left out: Vite's hot reload needs an inline script.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // WebAssembly only (the camera's barcode reader on browsers without one built in); JS eval stays blocked.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const contentSecurityPolicy = (): Plugin => ({
  name: "content-security-policy",
  apply: "build",
  transformIndexHtml: () => [
    {
      tag: "meta",
      attrs: { "http-equiv": "Content-Security-Policy", content: CONTENT_SECURITY_POLICY },
      injectTo: "head-prepend",
    },
  ],
});

export default defineConfig({
  plugins: [react(), contentSecurityPolicy()],
  // The barcode reader's WebAssembly is bundled inline (packages/app/src/lib/barcode-reader.ts).
  assetsInclude: ["**/*.wasm"],
  server: { port: 5180, proxy },
  preview: { port: 5181, proxy },
});
