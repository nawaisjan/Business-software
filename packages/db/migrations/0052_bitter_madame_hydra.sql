CREATE TABLE `item_branches` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`item_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`sold` integer NOT NULL,
	`sale_price` integer,
	`created_at` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `item_branches_item_branch_idx` ON `item_branches` (`item_id`,`branch_id`);--> statement-breakpoint
CREATE INDEX `item_branches_branch_idx` ON `item_branches` (`branch_id`);--> statement-breakpoint
ALTER TABLE `items` ADD `all_branches` integer DEFAULT true NOT NULL;