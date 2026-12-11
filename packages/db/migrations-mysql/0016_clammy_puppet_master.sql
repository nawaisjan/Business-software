CREATE TABLE `loans` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`lender` varchar(255) NOT NULL,
	`note` varchar(255),
	`archived_at` bigint,
	`created_at` bigint NOT NULL,
	`version` bigint NOT NULL DEFAULT 1,
	`updated_at` bigint NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `loans_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `money_entries` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`account_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`kind` varchar(32) NOT NULL,
	`amount` bigint NOT NULL,
	`interest` bigint NOT NULL DEFAULT 0,
	`loan_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`category` varchar(255),
	`note` varchar(255),
	`date` bigint NOT NULL,
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`voided_at` bigint,
	`created_at` bigint NOT NULL,
	`version` bigint NOT NULL DEFAULT 1,
	`updated_at` bigint NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `money_entries_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `loans` ADD CONSTRAINT `loans_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `money_entries` ADD CONSTRAINT `money_entries_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `money_entries` ADD CONSTRAINT `money_entries_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `money_entries` ADD CONSTRAINT `money_entries_account_id_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `money_entries` ADD CONSTRAINT `money_entries_loan_id_loans_id_fk` FOREIGN KEY (`loan_id`) REFERENCES `loans`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `money_entries` ADD CONSTRAINT `money_entries_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `money_entries_business_date_idx` ON `money_entries` (`business_id`,`date`);