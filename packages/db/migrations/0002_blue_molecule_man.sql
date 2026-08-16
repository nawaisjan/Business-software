CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `units` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `items` ADD `category_id` text REFERENCES categories(id);--> statement-breakpoint
ALTER TABLE `items` ADD `unit_id` text REFERENCES units(id);--> statement-breakpoint
ALTER TABLE `items` ADD `secondary_unit_id` text REFERENCES units(id);--> statement-breakpoint
ALTER TABLE `items` ADD `unit_conversion_factor` integer;--> statement-breakpoint
ALTER TABLE `items` ADD `wholesale_price` integer;--> statement-breakpoint
ALTER TABLE `items` ADD `min_wholesale_qty` integer;--> statement-breakpoint
ALTER TABLE `items` ADD `image` blob;