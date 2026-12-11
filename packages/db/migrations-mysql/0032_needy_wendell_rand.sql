ALTER TABLE `branches` ADD `phone` varchar(255);--> statement-breakpoint
ALTER TABLE `branches` ADD `archived_at` bigint;--> statement-breakpoint
ALTER TABLE `warehouses` ADD `kind` varchar(32) DEFAULT 'godown' NOT NULL;--> statement-breakpoint
ALTER TABLE `warehouses` ADD `archived_at` bigint;--> statement-breakpoint
ALTER TABLE `users` ADD `archived_at` bigint;--> statement-breakpoint
ALTER TABLE `devices` ADD `branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `devices` ADD CONSTRAINT `devices_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;