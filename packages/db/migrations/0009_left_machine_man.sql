ALTER TABLE `sale_items` ADD `unit_cost` integer;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `cost_total` integer;--> statement-breakpoint
CREATE INDEX `sale_items_sale_idx` ON `sale_items` (`sale_id`);--> statement-breakpoint
CREATE INDEX `sale_items_item_idx` ON `sale_items` (`item_id`);--> statement-breakpoint
ALTER TABLE `stock_ledger` ADD `value_delta` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `stock_ledger_item_warehouse_idx` ON `stock_ledger` (`item_id`,`warehouse_id`);--> statement-breakpoint
CREATE INDEX `stock_ledger_ref_idx` ON `stock_ledger` (`ref_type`,`ref_id`);--> statement-breakpoint
-- Costing baseline for shops that already have stock: one value-only row per item
-- (change_qty 0, reason cost_revaluation) worth current qty x current purchase price,
-- so average cost starts from what the shop had entered. Items without a purchase price
-- stay unvalued (cost unknown). Fresh databases have no stock, so this inserts nothing.
INSERT INTO `stock_ledger` (`id`, `business_id`, `warehouse_id`, `item_id`, `change_qty`, `reason`, `ref_type`, `ref_id`, `value_delta`, `created_at`)
SELECT
  lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' ||
    substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
  sl.`business_id`, MIN(sl.`warehouse_id`), sl.`item_id`, 0, 'cost_revaluation', 'costing_baseline', sl.`item_id`,
  SUM(sl.`change_qty`) * i.`purchase_price`,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM `stock_ledger` sl
INNER JOIN `items` i ON i.`id` = sl.`item_id`
WHERE i.`purchase_price` IS NOT NULL AND i.`purchase_price` > 0
GROUP BY sl.`business_id`, sl.`item_id`
HAVING SUM(sl.`change_qty`) > 0;
