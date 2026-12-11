ALTER TABLE `purchase_items` ADD `tax_rate` integer;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `tax_kind` text;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `tax` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `amount` integer;--> statement-breakpoint
ALTER TABLE `purchases` ADD `tax` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchases` ADD `prices_include_tax` integer;