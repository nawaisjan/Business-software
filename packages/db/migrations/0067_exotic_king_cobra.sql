ALTER TABLE `businesses` ADD `bill_line_description` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `description` text;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `description` text;