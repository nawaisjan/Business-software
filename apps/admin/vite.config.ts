import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { contentSecurityPolicy } from "../../scripts/content-security-policy";

/** The server the dev page talks to (apps/server with ADMIN_SECRET_KEY set). */
const server = process.env.BS_SERVER_URL ?? "http://localhost:3000";

export default defineConfig({
  // The server serves the built panel here (apps/server/src/admin/routes.ts).
  base: "/admin/",
  plugins: [react(), contentSecurityPolicy()],
  server: { port: 5182, proxy: { "/admin-api": server } },
});
