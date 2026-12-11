#!/usr/bin/env node
/**
 * Builds the installer: `node scripts/dist.cjs [electron-builder args]`, e.g. `--win` (default) or `--mac`.
 *
 * electron-builder swaps better-sqlite3's binary in node_modules for the target's (a Windows DLL
 * when building for Windows on a Mac), and pnpm shares that one copy with the whole workspace.
 * So afterwards, success or not, this computer's own Electron build is put back; otherwise the
 * dev app and the Electron tests can't open their database.
 */
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const run = (cmd, args) => spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" }).status ?? 1;
const targets = process.argv.slice(2);
const builder = run("electron-builder", [...(targets.length ? targets : ["--win"]), "--publish=never"]);
const restore = run(process.execPath, [path.join(__dirname, "rebuild-native-for-electron.cjs")]);
process.exit(builder || restore);
