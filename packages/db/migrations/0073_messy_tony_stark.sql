CREATE TABLE `item_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`item_id` text NOT NULL,
	`batch_no` text NOT NULL,
	`expires_on` integer,
	`manufactured_on` integer,
	`stopped_at` integer,
	`created_at` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `item_batches_item_idx` ON `item_batches` (`item_id`);--> statement-breakpoint
ALTER TABLE `businesses` ADD `track_batches` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `items` ADD `has_batch` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD `batch_id` text REFERENCES item_batches(id);--> statement-breakpoint
ALTER TABLE `stock_ledger` ADD `batch_id` text REFERENCES item_batches(id);