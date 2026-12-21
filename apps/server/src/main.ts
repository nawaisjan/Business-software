import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMysqlDbClient, migrateMysql, repairStockTotals } from "@business-suite/db/mysql";
import { redateOldDeletesForAllBusinesses, type Db } from "@business-suite/core";
import { countOldHistory } from "@business-suite/sync/history";
import { buildServer } from "./app";
import { createFbrServer } from "./fbr";
import { repeat } from "./repeat";
import { parseSecret } from "./secrets";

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
 * - ADMIN_SECRET_KEY: 32 random bytes (64 hex characters). Turns on our Admin panel at /admin/, and the
 *   trial for new shops. It encrypts the team's phone-code secrets: keep it safe and don't change it.
 * - ADMIN_SETUP_CODE: a long code you make up; it creates the first admin, then can be removed
 * - ADMIN_HOST: optional; the panel answers only at this host name (e.g. admin.example.com)
 * - SUPPORT_PIN_KEY: the private key that reads owners' "Forgot PIN" messages (scripts/pin-help-keys.ts)
 *
 * The built server (`pnpm build:online` → apps/server/dist, see scripts/build.mjs) is one folder:
 * main.js (CommonJS), the database migrations, the web app, which it serves at "/", and the Admin panel. In development the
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
  const { ADMIN_SECRET_KEY, ADMIN_SETUP_CODE, ADMIN_HOST, SUPPORT_PIN_KEY, WEB_URL } = process.env;
  const admin = ADMIN_SECRET_KEY
    ? {
        secret: parseSecret("ADMIN_SECRET_KEY", ADMIN_SECRET_KEY),
        setupCode: ADMIN_SETUP_CODE?.trim() || undefined,
        host: ADMIN_HOST?.trim() || undefined,
        panelUrl: `${ADMIN_HOST?.trim() ? `https://${ADMIN_HOST.trim()}` : (WEB_URL ?? "http://localhost:5182").replace(/\/+$/, "")}/admin`,
        pinHelpKey: SUPPORT_PIN_KEY && parseSecret("SUPPORT_PIN_KEY", SUPPORT_PIN_KEY).toString("hex"),
        webRoot: built ? path.join(here, "admin") : undefined,
      }
    : undefined;
  const app = await buildServer({
    db,
    trustProxy: process.env.TRUST_PROXY === "true",
    webUrl: WEB_URL,
    admin,
    webRoot: built ? path.join(here, "web") : undefined,
    logger: true,
    fbr,
  });
  await app.listen({ port: Number(process.env.PORT ?? 3000), host: process.env.HOST ?? "0.0.0.0" });
  fbr?.startWorker();
  // Counts each shop once a day; hourly, so a restart or a sleeping host only delays it.
  repeat(
    () => countOldHistory(db),
    60 * 60_000,
    (error) => console.error("Counting old history failed:", error),
  );
  // Ready stock totals always match the ledger; if one ever doesn't, put it right and say so.
  repeat(
    async () => {
      const wrong = await repairStockTotals(db);
      if (wrong.length) console.error("Stock totals didn't match the ledger and were made again for shops:", wrong);
    },
    24 * 60 * 60_000,
    (error) => console.error("Checking stock totals failed:", error),
  );
}

start().catch((error: unknown) => {
  console.error("The server could not start:", error);
  process.exit(1);
});
