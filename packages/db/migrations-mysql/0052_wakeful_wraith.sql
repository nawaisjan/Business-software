ALTER TABLE `businesses` ADD `bill_line_description` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `description` varchar(255);--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `description` varchar(255);