ALTER TABLE `journal_entries` ADD `branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `journal_entries` ADD CONSTRAINT `journal_entries_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `journal_entries_branch_idx` ON `journal_entries` (`business_id`,`branch_id`);--> statement-breakpoint
-- B4 (plans/research/branches.md): existing entries get their branch by the same rules as postJournal.
-- 1. From the document.
UPDATE `journal_entries` SET `branch_id` = CASE `ref_type`
  WHEN 'sale' THEN (SELECT d.`branch_id` FROM `sales` d WHERE d.`id` = `journal_entries`.`ref_id`)
  WHEN 'sale_payment' THEN (SELECT d.`branch_id` FROM `sales` d WHERE d.`id` = `journal_entries`.`ref_id`)
  WHEN 'purchase' THEN (SELECT d.`branch_id` FROM `purchases` d WHERE d.`id` = `journal_entries`.`ref_id`)
  WHEN 'sale_return' THEN (SELECT d.`branch_id` FROM `sale_returns` d WHERE d.`id` = `journal_entries`.`ref_id`)
  WHEN 'purchase_return' THEN (SELECT d.`branch_id` FROM `purchase_returns` d WHERE d.`id` = `journal_entries`.`ref_id`)
  WHEN 'expense' THEN (SELECT d.`branch_id` FROM `expenses` d WHERE d.`id` = `journal_entries`.`ref_id`)
  WHEN 'money_entry' THEN (SELECT d.`branch_id` FROM `money_entries` d WHERE d.`id` = `journal_entries`.`ref_id`)
END
WHERE `reverses_id` IS NULL AND `ref_type` IN ('expense', 'money_entry', 'purchase', 'purchase_return', 'sale', 'sale_payment', 'sale_return');--> statement-breakpoint
-- 2. Else from the stock place it moved (written off on a transfer: the sending branch), then the cash drawer.
UPDATE `journal_entries` SET `branch_id` = COALESCE(
  (SELECT w.`branch_id` FROM `journal_lines` l
    JOIN `stock_ledger` s ON s.`id` = l.`source_row_id` JOIN `warehouses` w ON w.`id` = s.`warehouse_id`
    WHERE l.`entry_id` = `journal_entries`.`id` AND w.`branch_id` IS NOT NULL ORDER BY l.`position` LIMIT 1),
  (SELECT t.`from_branch_id` FROM `journal_lines` l
    JOIN `stock_ledger` s ON s.`id` = l.`source_row_id` JOIN `stock_transfers` t ON t.`id` = s.`ref_id`
    WHERE l.`entry_id` = `journal_entries`.`id` AND s.`ref_type` = 'stock_transfer' ORDER BY l.`position` LIMIT 1),
  (SELECT a.`branch_id` FROM `journal_lines` l
    JOIN `account_ledger` c ON c.`id` = l.`source_row_id` JOIN `accounts` a ON a.`id` = c.`account_id`
    WHERE l.`entry_id` = `journal_entries`.`id` AND a.`branch_id` IS NOT NULL ORDER BY l.`position` LIMIT 1)
)
WHERE `reverses_id` IS NULL AND `branch_id` IS NULL;--> statement-breakpoint
-- 3. A mirror entry belongs where the entry it undoes does (the copy stops MariaDB reading the table it updates).
UPDATE `journal_entries` SET `branch_id` = (
  SELECT o.`branch_id` FROM (SELECT DISTINCT `id`, `branch_id` FROM `journal_entries`) o WHERE o.`id` = `journal_entries`.`reverses_id`
)
WHERE `reverses_id` IS NOT NULL;
