ALTER TABLE `sale_items` ADD `discount` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `tax_rate` bigint;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `tax_kind` varchar(32);--> statement-breakpoint
ALTER TABLE `sale_items` ADD `tax` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `amount` bigint;--> statement-breakpoint
ALTER TABLE `sales` ADD `prices_include_tax` boolean;