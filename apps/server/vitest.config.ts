import { defineConfig } from "vitest/config";

/**
 * Server tests run against MariaDB (like production): "@business-suite/db" resolves to its MySQL
 * tables, and each worker gets its own database (bs_srv_<n>), prepared by the global setup.
 */
const conditions = ["mysql"];
// Set here, not in test.env: the global setup runs in this process and must see them too.
process.env.TEST_DB = "mariadb";
process.env.TEST_DB_PREFIX = "bs_srv";

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: conditions } },
  test: {
    environment: "node",
    maxWorkers: 3,
    minWorkers: 1,
    hookTimeout: 30_000,
    testTimeout: 30_000,
    setupFiles: ["@business-suite/core/test-utils/check-stock-totals"],
    globalSetup: ["@business-suite/core/test-utils/mariadb-global-setup"],
  },
});
