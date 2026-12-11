ALTER TABLE `sale_items` ADD `discount` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `tax_rate` integer;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `tax_kind` text;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `tax` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `amount` integer;--> statement-breakpoint
ALTER TABLE `sales` ADD `prices_include_tax` integer;