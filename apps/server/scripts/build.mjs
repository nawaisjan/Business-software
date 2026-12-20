// Builds the server into one folder a host can start with `node apps/server/dist/main.js`
// (Hostinger: plans/Business Suite production plan.md, Release). Run after the web app's build.
import { cpSync, existsSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const server = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(server, "dist");
const web = path.join(server, "..", "web", "dist");
const admin = path.join(server, "..", "admin", "dist");
for (const [name, dist] of Object.entries({ web, admin }))
  if (!existsSync(path.join(dist, "index.html")))
    throw new Error(`Build the ${name} app first: pnpm --filter @business-suite/${name} build`);

rmSync(out, { recursive: true, force: true });
await build({
  entryPoints: [path.join(server, "src", "main.ts")],
  outfile: path.join(out, "main.js"),
  bundle: true,
  platform: "node",
  target: "node22",
  // CommonJS, so it starts both with `node main.js` and when a host's starter require()s it
  // (Hostinger's does; a require()d ES module can't use top-level await).
  format: "cjs",
  conditions: ["mysql"], // the MariaDB tables, as in `tsx --conditions=mysql`
  // The code finds its files from import.meta.url, which CommonJS doesn't have.
  define: { "import.meta.url": "__fileUrl" },
  banner: { js: 'const __fileUrl = require("node:url").pathToFileURL(__filename).href;' },
  logLevel: "warning",
});
// apps/server/package.json says "type": "module"; this folder's own file makes main.js CommonJS.
writeFileSync(path.join(out, "package.json"), '{ "type": "commonjs" }\n');
cpSync(path.join(server, "..", "..", "packages", "db", "migrations-mysql"), path.join(out, "migrations-mysql"), {
  recursive: true,
});
cpSync(web, path.join(out, "web"), { recursive: true });
cpSync(admin, path.join(out, "admin"), { recursive: true });
console.log(`Server built: ${path.relative(process.cwd(), out)}`);
