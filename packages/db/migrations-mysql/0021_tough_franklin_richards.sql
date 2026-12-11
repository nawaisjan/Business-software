CREATE TABLE `brands` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name` varchar(255) NOT NULL,
	`archived_at` bigint,
	`created_at` bigint NOT NULL,
	`version` bigint NOT NULL DEFAULT 1,
	`updated_at` bigint NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `brands_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `item_packings` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`item_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`unit_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`factor` bigint NOT NULL,
	`barcode` varchar(255),
	`sale_price` bigint,
	`archived_at` bigint,
	`created_at` bigint NOT NULL,
	`version` bigint NOT NULL DEFAULT 1,
	`updated_at` bigint NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `item_packings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `items` ADD `brand_id` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `categories` ADD `parent_id` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `categories` ADD `archived_at` bigint;--> statement-breakpoint
ALTER TABLE `units` ADD `archived_at` bigint;--> statement-breakpoint
ALTER TABLE `sale_items` ADD `unit_name` varchar(255);--> statement-breakpoint
ALTER TABLE `sale_items` ADD `unit_factor` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `unit_name` varchar(255);--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `unit_factor` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_return_items` ADD `unit_name` varchar(255);--> statement-breakpoint
ALTER TABLE `sale_return_items` ADD `unit_factor` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_return_items` ADD `unit_name` varchar(255);--> statement-breakpoint
ALTER TABLE `purchase_return_items` ADD `unit_factor` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `brands` ADD CONSTRAINT `brands_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `item_packings` ADD CONSTRAINT `item_packings_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `item_packings` ADD CONSTRAINT `item_packings_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `item_packings` ADD CONSTRAINT `item_packings_unit_id_units_id_fk` FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `item_packings_item_idx` ON `item_packings` (`item_id`);--> statement-breakpoint
ALTER TABLE `items` ADD CONSTRAINT `items_brand_id_brands_id_fk` FOREIGN KEY (`brand_id`) REFERENCES `brands`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `categories` ADD CONSTRAINT `categories_parent_id_categories_id_fk` FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON DELETE no action ON UPDATE no action;