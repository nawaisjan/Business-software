CREATE TABLE `link_requests` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`secret_hash` char(64) NOT NULL,
	`created_at` bigint NOT NULL,
	`expires_at` bigint NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`device_name` varchar(60),
	`approved_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`approved_at` bigint,
	`used_at` bigint,
	CONSTRAINT `link_requests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `link_requests` ADD CONSTRAINT `link_requests_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `link_requests` ADD CONSTRAINT `link_requests_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `link_requests` ADD CONSTRAINT `link_requests_approved_by_users_id_fk` FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;