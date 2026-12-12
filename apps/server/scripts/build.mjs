// Builds the server into one folder a host can start with `node apps/server/dist/main.js`
// (Hostinger: plans/Business Suite production plan.md, Release). Run after the web app's build.
import { cpSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const server = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(server, "dist");
const web = path.join(server, "..", "web", "dist");
if (!existsSync(path.join(web, "index.html")))
  throw new Error("Build the web app first: pnpm --filter @business-suite/web build");

rmSync(out, { recursive: true, force: true });
await build({
  entryPoints: [path.join(server, "src", "main.ts")],
  outfile: path.join(out, "main.js"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  conditions: ["mysql"], // the MariaDB tables, as in `tsx --conditions=mysql`
  // Some bundled packages are CommonJS and call require().
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: "warning",
});
cpSync(path.join(server, "..", "..", "packages", "db", "migrations-mysql"), path.join(out, "migrations-mysql"), {
  recursive: true,
});
cpSync(web, path.join(out, "web"), { recursive: true });
console.log(`Server built: ${path.relative(process.cwd(), out)}`);
