import { defineConfig } from "vitest/config";

/**
 * The tills are SQLite (like the desktop, so run under Electron's Node: pnpm test:sync:electron);
 * the server runs as its own process on MariaDB, started by the tests.
 */
export default defineConfig({
  test: {
    environment: "node",
    fileParallelism: false,
    hookTimeout: 60_000,
    testTimeout: 120_000,
  },
});
