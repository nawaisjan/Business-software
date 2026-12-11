import { createMysqlDbClient, migrateMysql } from "@business-suite/db/mysql";
import { buildServer } from "./app";

/**
 * Starts the server. Settings come from the environment:
 * - DATABASE_URL (required): mysql://user:password@host:3306/database (MariaDB 11 / MySQL 8)
 * - PORT (default 3000), HOST (default 0.0.0.0)
 * - TRUST_PROXY: "true" behind a reverse proxy that terminates HTTPS (so client IPs are real)
 * - WEB_URL: where the web app is served, for the QR code a new computer shows (default http://localhost:5180)
 * - TZ: the shops' time zone for "today" in reports (default Asia/Karachi)
 */
process.env.TZ ??= "Asia/Karachi";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required, e.g. mysql://user:password@localhost:3306/business_suite");
  process.exit(1);
}

const db = createMysqlDbClient({ uri: url });
await migrateMysql(db);
const app = await buildServer({ db, trustProxy: process.env.TRUST_PROXY === "true", webUrl: process.env.WEB_URL, logger: true });
await app.listen({ port: Number(process.env.PORT ?? 3000), host: process.env.HOST ?? "0.0.0.0" });
