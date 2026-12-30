ALTER TABLE `stock_transfer_items` MODIFY COLUMN `qty` decimal(18,3) NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_items` MODIFY COLUMN `qty` decimal(18,3) NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_items` MODIFY COLUMN `qty` decimal(18,3) NOT NULL;--> statement-breakpoint
ALTER TABLE `stock_ledger` MODIFY COLUMN `change_qty` decimal(18,3) NOT NULL;--> statement-breakpoint
ALTER TABLE `stock_totals` MODIFY COLUMN `qty` decimal(18,3) NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_return_items` MODIFY COLUMN `qty` decimal(18,3) NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_return_items` MODIFY COLUMN `qty` decimal(18,3) NOT NULL;