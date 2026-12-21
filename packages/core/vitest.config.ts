import { defineConfig } from "vitest/config";

/** TEST_DB=mariadb runs the same suite against MariaDB: "@business-suite/db" then resolves to its MySQL tables. */
const mariadb = process.env.TEST_DB === "mariadb";
const conditions = mariadb ? ["mysql"] : [];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: conditions } },
  test: {
    environment: "node",
    setupFiles: ["./src/test-utils/check-stock-totals.ts"],
    // A real MariaDB: the global setup creates and migrates one database per worker (so the worker
    // count is set here); queries over a socket are slower than in-memory SQLite.
    ...(mariadb && { maxWorkers: 6, minWorkers: 1, hookTimeout: 30_000, testTimeout: 30_000, globalSetup: ["./src/test-utils/mariadb-global-setup.ts"] }),
  },
});
