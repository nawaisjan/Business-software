CREATE TABLE `journal_entries` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`date` bigint NOT NULL,
	`ref_type` varchar(255) NOT NULL,
	`ref_id` varchar(255),
	`reverses_id` varchar(255),
	`memo` varchar(255),
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` bigint NOT NULL,
	CONSTRAINT `journal_entries_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `journal_lines` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`entry_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`position` bigint NOT NULL DEFAULT 0,
	`date` bigint NOT NULL,
	`ledger_account_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`party_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`amount` bigint NOT NULL,
	`source_row_id` varchar(255),
	CONSTRAINT `journal_lines_id` PRIMARY KEY(`id`),
	CONSTRAINT `journal_lines_source_row_idx` UNIQUE(`source_row_id`)
);
--> statement-breakpoint
CREATE TABLE `ledger_accounts` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name` varchar(255) NOT NULL,
	`type` varchar(32) NOT NULL,
	`role` varchar(32),
	`account_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`archived_at` bigint,
	`created_at` bigint NOT NULL,
	`version` bigint NOT NULL DEFAULT 1,
	`updated_at` bigint NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `ledger_accounts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `businesses` ADD `financial_year_start_month` bigint DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE `journal_entries` ADD CONSTRAINT `journal_entries_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_entries` ADD CONSTRAINT `journal_entries_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_entry_id_journal_entries_id_fk` FOREIGN KEY (`entry_id`) REFERENCES `journal_entries`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_ledger_account_id_ledger_accounts_id_fk` FOREIGN KEY (`ledger_account_id`) REFERENCES `ledger_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_party_id_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ledger_accounts` ADD CONSTRAINT `ledger_accounts_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ledger_accounts` ADD CONSTRAINT `ledger_accounts_account_id_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `journal_entries_ref_idx` ON `journal_entries` (`ref_type`,`ref_id`);--> statement-breakpoint
CREATE INDEX `journal_entries_business_date_idx` ON `journal_entries` (`business_id`,`date`);--> statement-breakpoint
CREATE INDEX `journal_lines_account_date_idx` ON `journal_lines` (`business_id`,`ledger_account_id`,`date`);--> statement-breakpoint
CREATE INDEX `journal_lines_entry_idx` ON `journal_lines` (`entry_id`);--> statement-breakpoint
CREATE INDEX `journal_lines_party_idx` ON `journal_lines` (`party_id`);