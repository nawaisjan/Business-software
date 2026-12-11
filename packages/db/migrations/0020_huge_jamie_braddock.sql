ALTER TABLE `sale_items` ADD `position` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `position` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_return_items` ADD `position` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_return_items` ADD `position` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Existing lines keep the order they were entered in (SQLite's insertion order, per bill).
UPDATE `sale_items` SET `position` = (SELECT COUNT(*) FROM `sale_items` s2 WHERE s2.`sale_id` = `sale_items`.`sale_id` AND s2.rowid < `sale_items`.rowid);--> statement-breakpoint
UPDATE `purchase_items` SET `position` = (SELECT COUNT(*) FROM `purchase_items` p2 WHERE p2.`purchase_id` = `purchase_items`.`purchase_id` AND p2.rowid < `purchase_items`.rowid);--> statement-breakpoint
UPDATE `sale_return_items` SET `position` = (SELECT COUNT(*) FROM `sale_return_items` r2 WHERE r2.`return_id` = `sale_return_items`.`return_id` AND r2.rowid < `sale_return_items`.rowid);--> statement-breakpoint
UPDATE `purchase_return_items` SET `position` = (SELECT COUNT(*) FROM `purchase_return_items` r2 WHERE r2.`return_id` = `purchase_return_items`.`return_id` AND r2.rowid < `purchase_return_items`.rowid);
