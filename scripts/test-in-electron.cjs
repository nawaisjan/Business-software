#!/usr/bin/env node
/**
 * Runs a package's Vitest suite under Electron's bundled Node (packages/core, packages/sync).
 *
 * Locally, better-sqlite3 is usually built for Electron (so the app runs), which makes a
 * plain-Node `pnpm --filter @business-suite/<pkg> test` fail with NODE_MODULE_VERSION
 * errors. Running the tests inside Electron (ELECTRON_RUN_AS_NODE) uses the same binary as
 * the app, so no rebuild juggling is needed. CI keeps using plain Node (nothing there is
 * rebuilt for Electron).
 *
 * Usage: node scripts/test-in-electron.cjs <package dir> [vitest args, e.g. a file path]
 * (pnpm test:core:electron, pnpm test:sync:electron)
 */
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const packageDir = path.join(root, process.argv[2]);
const electronBinary = require(require.resolve("electron", { paths: [path.join(root, "apps", "desktop")] }));
const vitestEntry = path.join(path.dirname(require.resolve("vitest/package.json", { paths: [packageDir] })), "vitest.mjs");

const result = spawnSync(electronBinary, [vitestEntry, "run", ...process.argv.slice(3)], {
  cwd: packageDir,
  stdio: "inherit",
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
});

process.exit(result.status ?? 1);
