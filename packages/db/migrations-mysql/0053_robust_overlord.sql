ALTER TABLE `businesses` ADD `bill_line_discount` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `item_discount` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `item_discount` bigint DEFAULT 0 NOT NULL;