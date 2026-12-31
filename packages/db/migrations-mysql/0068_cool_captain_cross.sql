ALTER TABLE `item_packings` MODIFY COLUMN `factor` decimal(18,3) NOT NULL;--> statement-breakpoint
ALTER TABLE `stock_transfer_items` MODIFY COLUMN `unit_factor` decimal(18,3) NOT NULL DEFAULT 1;--> statement-breakpoint
ALTER TABLE `sale_items` MODIFY COLUMN `unit_factor` decimal(18,3) NOT NULL DEFAULT 1;--> statement-breakpoint
ALTER TABLE `purchase_items` MODIFY COLUMN `unit_factor` decimal(18,3) NOT NULL DEFAULT 1;--> statement-breakpoint
ALTER TABLE `sale_return_items` MODIFY COLUMN `unit_factor` decimal(18,3) NOT NULL DEFAULT 1;--> statement-breakpoint
ALTER TABLE `purchase_return_items` MODIFY COLUMN `unit_factor` decimal(18,3) NOT NULL DEFAULT 1;