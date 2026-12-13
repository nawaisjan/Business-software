ALTER TABLE `businesses` ADD `province` varchar(32);--> statement-breakpoint
ALTER TABLE `businesses` ADD `further_tax_rate` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `advance_tax_rate` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `parties` ADD `strn` varchar(255);--> statement-breakpoint
ALTER TABLE `parties` ADD `province` varchar(32);--> statement-breakpoint
ALTER TABLE `parties` ADD `advance_tax` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `further_tax` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `further_tax` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `advance_tax` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_return_items` ADD `further_tax` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD `further_tax` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD `advance_tax` bigint DEFAULT 0 NOT NULL;