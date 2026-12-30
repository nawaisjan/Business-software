/**
 * The SQL behind stock_totals (schema/stock-totals.ts), the same on SQLite and MariaDB. Quantities are
 * rounded to 3 decimals, so SQLite's floats never leave 0.7000000000000001 (plans/research/selling-in-parts.md).
 */

const COLUMNS = "item_id, warehouse_id, business_id, qty, value";
const FROM_LEDGER =
  "SELECT item_id, warehouse_id, business_id, ROUND(SUM(change_qty), 3) AS qty, SUM(value_delta) AS value FROM stock_ledger";
const GROUPED = "GROUP BY item_id, warehouse_id, business_id";
const LEDGER = `${FROM_LEDGER} ${GROUPED}`;
const TOTALS = `SELECT ${COLUMNS} FROM stock_totals`;

/** The shops (business_id) with a total that is missing, extra or different from the ledger. */
export const WRONG_STOCK_TOTALS =
  `SELECT DISTINCT business_id FROM (` +
  `SELECT * FROM (${LEDGER} EXCEPT ${TOTALS}) missing UNION ALL SELECT * FROM (${TOTALS} EXCEPT ${LEDGER}) extra) wrong`;

/** Makes one shop's totals again from its ledger: both statements in one transaction, `?` is the business. */
export const REBUILD_STOCK_TOTALS = [
  "DELETE FROM stock_totals WHERE business_id = ?",
  `INSERT INTO stock_totals (${COLUMNS}) ${FROM_LEDGER} WHERE business_id = ? ${GROUPED}`,
] as const;
