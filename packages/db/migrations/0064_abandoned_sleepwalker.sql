ALTER TABLE `businesses` ADD `province` text;--> statement-breakpoint
ALTER TABLE `businesses` ADD `further_tax_rate` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `advance_tax_rate` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `parties` ADD `strn` text;--> statement-breakpoint
ALTER TABLE `parties` ADD `province` text;--> statement-breakpoint
ALTER TABLE `parties` ADD `advance_tax` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `further_tax` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `further_tax` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `advance_tax` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_return_items` ADD `further_tax` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD `further_tax` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD `advance_tax` integer DEFAULT 0 NOT NULL;