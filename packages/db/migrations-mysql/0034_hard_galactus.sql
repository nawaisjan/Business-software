CREATE TABLE `item_branches` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`item_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`sold` boolean NOT NULL,
	`sale_price` bigint,
	`created_at` bigint NOT NULL,
	`version` bigint NOT NULL DEFAULT 1,
	`updated_at` bigint NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `item_branches_id` PRIMARY KEY(`id`),
	CONSTRAINT `item_branches_item_branch_idx` UNIQUE(`item_id`,`branch_id`)
);
--> statement-breakpoint
ALTER TABLE `items` ADD `all_branches` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `item_branches` ADD CONSTRAINT `item_branches_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `item_branches` ADD CONSTRAINT `item_branches_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `item_branches` ADD CONSTRAINT `item_branches_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `item_branches_branch_idx` ON `item_branches` (`branch_id`);