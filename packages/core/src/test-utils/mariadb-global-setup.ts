import { sql } from "drizzle-orm";
import type { GlobalSetupContext } from "vitest/node";
import { connectTestMariaDb, prepareWorkerDatabase, workerDatabase, TEST_DB_PREFIX } from "./create-test-db";

/**
 * Once per MariaDB test run: drop every worker database of this suite (<prefix>_*), then create and migrate one
 * per worker from the current migrations — here, outside any test's time limit, so a growing
 * schema never times out a worker's first test. Only those databases are ever touched.
 */
export default async function setup({ config }: GlobalSetupContext) {
  const admin = connectTestMariaDb();
  try {
    if (!/^[a-z]+_[a-z]+$/.test(TEST_DB_PREFIX)) throw new Error(`Unexpected test database prefix: ${TEST_DB_PREFIX}`);
    const pattern = `${TEST_DB_PREFIX.replace(/_/g, "\\_")}\\_%`;
    const [rows] = await admin.execute(sql`SELECT schema_name AS name FROM information_schema.schemata WHERE schema_name LIKE ${pattern}`);
    for (const { name } of rows as unknown as { name: string }[]) {
      if (new RegExp(`^${TEST_DB_PREFIX}_\\w+$`).test(name)) await admin.execute(sql.raw(`DROP DATABASE \`${name}\``));
    }
  } finally {
    await (admin.$client as unknown as { end(): Promise<void> }).end();
  }
  if (!config.maxWorkers) throw new Error("Set test.maxWorkers in vitest.config.ts: one database is prepared per worker.");
  const workers = Array.from({ length: config.maxWorkers }, (_, i) => workerDatabase(i + 1));
  const clients = await Promise.all(workers.map(prepareWorkerDatabase));
  await Promise.all(clients.map((db) => (db.$client as unknown as { end(): Promise<void> }).end()));
}
