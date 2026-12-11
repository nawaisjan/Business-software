CREATE TABLE `brands` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`name` text NOT NULL,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `item_packings` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`item_id` text NOT NULL,
	`unit_id` text NOT NULL,
	`factor` integer NOT NULL,
	`barcode` text,
	`sale_price` integer,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `item_packings_item_idx` ON `item_packings` (`item_id`);--> statement-breakpoint
ALTER TABLE `items` ADD `brand_id` text REFERENCES brands(id);--> statement-breakpoint
ALTER TABLE `categories` ADD `parent_id` text REFERENCES categories(id);--> statement-breakpoint
ALTER TABLE `categories` ADD `archived_at` integer;--> statement-breakpoint
ALTER TABLE `units` ADD `archived_at` integer;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `unit_name` text;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `unit_factor` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `unit_name` text;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `unit_factor` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_return_items` ADD `unit_name` text;--> statement-breakpoint
ALTER TABLE `sale_return_items` ADD `unit_factor` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_return_items` ADD `unit_name` text;--> statement-breakpoint
ALTER TABLE `purchase_return_items` ADD `unit_factor` integer DEFAULT 1 NOT NULL;