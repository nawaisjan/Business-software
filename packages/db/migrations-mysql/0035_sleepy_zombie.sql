CREATE TABLE `stock_transfer_items` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`transfer_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`position` bigint NOT NULL,
	`item_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`qty` bigint NOT NULL,
	`unit_name` varchar(255),
	`unit_factor` bigint NOT NULL DEFAULT 1,
	CONSTRAINT `stock_transfer_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `stock_transfers` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`number` varchar(255) NOT NULL,
	`date` bigint NOT NULL,
	`from_warehouse_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`to_warehouse_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`from_branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`to_branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`status` varchar(32) NOT NULL,
	`note` varchar(255),
	`sent_by` varchar(255),
	`sent_by_name` varchar(255),
	`closed_at` bigint,
	`created_at` bigint NOT NULL,
	`version` bigint NOT NULL DEFAULT 1,
	`updated_at` bigint NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `stock_transfers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `stock_transfer_items` ADD CONSTRAINT `stock_transfer_items_transfer_id_stock_transfers_id_fk` FOREIGN KEY (`transfer_id`) REFERENCES `stock_transfers`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stock_transfer_items` ADD CONSTRAINT `stock_transfer_items_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_from_warehouse_id_warehouses_id_fk` FOREIGN KEY (`from_warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_to_warehouse_id_warehouses_id_fk` FOREIGN KEY (`to_warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_from_branch_id_branches_id_fk` FOREIGN KEY (`from_branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_to_branch_id_branches_id_fk` FOREIGN KEY (`to_branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `stock_transfer_items_transfer_idx` ON `stock_transfer_items` (`transfer_id`);--> statement-breakpoint
CREATE INDEX `stock_transfers_status_idx` ON `stock_transfers` (`business_id`,`status`);--> statement-breakpoint
CREATE INDEX `stock_transfers_date_idx` ON `stock_transfers` (`business_id`,`date`);