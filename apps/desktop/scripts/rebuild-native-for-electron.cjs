#!/usr/bin/env node
/**
 * pnpm installs better-sqlite3 compiled against the Node.js binary that ran `pnpm
 * install` — but this app runs inside Electron, which bundles its own Node/V8 build
 * with a different native ABI. Loading a Node-ABI .node file inside Electron throws
 * NODE_MODULE_VERSION mismatch errors at runtime.
 *
 * Because pnpm hard-links one physical copy of better-sqlite3's binary across every
 * workspace package that depends on it (packages/core, packages/db, apps/desktop),
 * rebuilding it for Electron here also affects packages/core's Node-based test suite
 * until `pnpm install` (or this repo's equivalent restore step) puts the Node build
 * back. Run this script right before `pnpm dev`/`pnpm build` in apps/desktop, and
 * re-run `pnpm install` (or `pnpm --filter @business-suite/core test`, which will fail
 * loudly with the same ABI-mismatch error as a signal) before running core's tests
 * again.
 *
 * This fetches a prebuilt binary — the same mechanism better-sqlite3's own install
 * script (`prebuild-install || node-gyp rebuild`) uses — targeted at Electron's ABI,
 * so no C++ compiler is required.
 */
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function resolvePackageDir(pkgName) {
  const pkgJsonPath = require.resolve(`${pkgName}/package.json`, { paths: [process.cwd()] });
  return path.dirname(pkgJsonPath);
}

const electronVersion = require(path.join(resolvePackageDir("electron"), "package.json")).version;
const betterSqlite3Dir = resolvePackageDir("better-sqlite3");
const prebuildInstallBin = require.resolve("prebuild-install/bin.js", { paths: [betterSqlite3Dir] });

const targetPlatform = process.env.ELECTRON_TARGET_PLATFORM || process.platform;
const targetArch = process.env.ELECTRON_TARGET_ARCH || process.arch;

console.log(`Fetching better-sqlite3 prebuild for Electron ${electronVersion} (${targetPlatform}-${targetArch})...`);

const result = spawnSync(process.execPath, [prebuildInstallBin], {
  cwd: betterSqlite3Dir,
  stdio: "inherit",
  env: {
    ...process.env,
    npm_config_runtime: "electron",
    npm_config_target: electronVersion,
    npm_config_disturl: "https://electronjs.org/headers",
    // The machine running the app in dev. electron-builder rebuilds native modules for
    // the installer's own target when packaging, so this only needs to match the host.
    // Override with ELECTRON_TARGET_PLATFORM / ELECTRON_TARGET_ARCH if ever needed.
    npm_config_target_platform: targetPlatform,
    npm_config_target_arch: targetArch,
    npm_config_build_from_source: "false",
  },
});

if (result.status !== 0) {
  console.error("Failed to fetch the Electron-targeted better-sqlite3 prebuild.");
  process.exit(result.status ?? 1);
}

console.log("Done. better-sqlite3 is now built for Electron's ABI.");
console.log(
  "Note: packages/core's test suite (plain Node) will fail with an ABI mismatch until you run `pnpm install` again to restore the Node build.",
);
