ALTER TABLE `sale_return_items` ADD `tax` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD `tax` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_return_items` ADD `tax` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD `tax` bigint DEFAULT 0 NOT NULL;