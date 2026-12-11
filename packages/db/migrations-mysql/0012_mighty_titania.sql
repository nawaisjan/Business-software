ALTER TABLE `purchase_items` ADD `tax_rate` bigint;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `tax_kind` varchar(32);--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `tax` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `amount` bigint;--> statement-breakpoint
ALTER TABLE `purchases` ADD `tax` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchases` ADD `prices_include_tax` boolean;