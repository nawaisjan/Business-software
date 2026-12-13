import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMysqlDbClient, migrateMysql } from "@business-suite/db/mysql";
import { redateOldDeletesForAllBusinesses, type Db } from "@business-suite/core";
import { buildServer } from "./app";
import { createFbrServer } from "./fbr";

/**
 * Starts the server. Settings come from the environment:
 * - DATABASE_URL (required): mysql://user:password@host:3306/database (MariaDB 11+ / MySQL 8)
 * - PORT (default 3000), HOST (default 0.0.0.0)
 * - TRUST_PROXY: "true" behind a reverse proxy that terminates HTTPS (so client IPs are real)
 * - WEB_URL: where the web app is served, for the QR code a new computer shows (default http://localhost:5180)
 * - TZ: the shops' time zone for "today" in reports (default Asia/Karachi)
 * - FBR_SECRET_KEY: 32 random bytes (64 hex characters) that encrypt the shops' FBR keys; without it
 *   FBR can't be set up and no bills are sent. Keep it safe: the saved keys can't be read without it.
 * - FBR_SERVER_IP: this server's fixed public IP, which each shop gives FBR (shown in Settings → FBR)
 *
 * The built server (`pnpm build:online` → apps/server/dist, see scripts/build.mjs) is one folder:
 * main.js (CommonJS), the database migrations and the web app, which it serves at "/". In development the
 * web app runs on its own (Vite) and the migrations are read from packages/db.
 */
process.env.TZ ??= "Asia/Karachi";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required, e.g. mysql://user:password@localhost:3306/business_suite");
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const built = existsSync(path.join(here, "migrations-mysql"));

// No top-level await: the built file is CommonJS, which a host may load with require() (Hostinger does).
async function start() {
  const db = createMysqlDbClient({ uri: url! });
  await migrateMysql(db, built ? path.join(here, "migrations-mysql") : undefined);
  // One-time fix: deletes made before 2026-12-13 move to their own date in the books (same ids as the tills make).
  await redateOldDeletesForAllBusinesses(db as unknown as Db)
    .then((moved) => Object.keys(moved).length && console.log("Old deletes moved to their own date:", moved))
    .catch((error: unknown) => console.error("Couldn't move old deletes to their own date:", error));
  const fbr = process.env.FBR_SECRET_KEY
    ? createFbrServer(db, { secret: process.env.FBR_SECRET_KEY, serverAddress: process.env.FBR_SERVER_IP })
    : undefined;
  const app = await buildServer({
    db,
    trustProxy: process.env.TRUST_PROXY === "true",
    webUrl: process.env.WEB_URL,
    webRoot: built ? path.join(here, "web") : undefined,
    logger: true,
    fbrKeys: fbr?.keys,
  });
  await app.listen({ port: Number(process.env.PORT ?? 3000), host: process.env.HOST ?? "0.0.0.0" });
  fbr?.startWorker();
}

start().catch((error: unknown) => {
  console.error("The server could not start:", error);
  process.exit(1);
});
