CREATE TABLE `item_batches` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`item_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`batch_no` varchar(255) NOT NULL,
	`expires_on` bigint,
	`manufactured_on` bigint,
	`stopped_at` bigint,
	`created_at` bigint NOT NULL,
	`version` bigint NOT NULL DEFAULT 1,
	`updated_at` bigint NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `item_batches_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `businesses` ADD `track_batches` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `items` ADD `has_batch` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `batch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `stock_ledger` ADD `batch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `item_batches` ADD CONSTRAINT `item_batches_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `item_batches` ADD CONSTRAINT `item_batches_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `item_batches_item_idx` ON `item_batches` (`item_id`);--> statement-breakpoint
ALTER TABLE `purchase_items` ADD CONSTRAINT `purchase_items_batch_id_item_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `item_batches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stock_ledger` ADD CONSTRAINT `stock_ledger_batch_id_item_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `item_batches`(`id`) ON DELETE no action ON UPDATE no action;