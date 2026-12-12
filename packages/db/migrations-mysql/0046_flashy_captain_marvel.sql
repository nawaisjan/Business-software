CREATE TABLE `deletions` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`kind` varchar(32) NOT NULL,
	`ref_id` varchar(255) NOT NULL,
	`reason` varchar(32) NOT NULL,
	`note` varchar(255),
	`deleted_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`remade_as_id` varchar(255),
	`created_at` bigint NOT NULL,
	`version` bigint NOT NULL DEFAULT 1,
	`updated_at` bigint NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `deletions_id` PRIMARY KEY(`id`),
	CONSTRAINT `deletions_ref_idx` UNIQUE(`kind`,`ref_id`)
);
--> statement-breakpoint
ALTER TABLE `deletions` ADD CONSTRAINT `deletions_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `deletions` ADD CONSTRAINT `deletions_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `deletions` ADD CONSTRAINT `deletions_deleted_by_users_id_fk` FOREIGN KEY (`deleted_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;