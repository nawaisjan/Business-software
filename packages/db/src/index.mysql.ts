/**
 * The package's entry under the "mysql" export condition (server, MariaDB test run): the same
 * table names as src/index.ts, as MySQL tables, and no better-sqlite3. Types come from the
 * default entry — core is typed once and runs on either.
 */
export * from "./schema-mysql";
export * from "./mysql";
export * from "./writer";
export * from "./sync-tables";
export * from "./stock-totals";
export * from "./sync-triggers-mysql";
