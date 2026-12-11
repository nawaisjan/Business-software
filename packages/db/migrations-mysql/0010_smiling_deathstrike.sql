CREATE TABLE `tax_types` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name` varchar(255) NOT NULL,
	`rate` bigint NOT NULL,
	`kind` varchar(32) NOT NULL,
	`is_default` boolean NOT NULL DEFAULT false,
	`archived_at` bigint,
	`created_at` bigint NOT NULL,
	`version` bigint NOT NULL DEFAULT 1,
	`updated_at` bigint NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `tax_types_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `businesses` ADD `sales_tax_enabled` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `prices_include_tax` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `strn` varchar(255);--> statement-breakpoint
ALTER TABLE `items` ADD `tax_type_id` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `tax_types` ADD CONSTRAINT `tax_types_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `items` ADD CONSTRAINT `items_tax_type_id_tax_types_id_fk` FOREIGN KEY (`tax_type_id`) REFERENCES `tax_types`(`id`) ON DELETE no action ON UPDATE no action;