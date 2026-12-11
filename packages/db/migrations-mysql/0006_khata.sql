CREATE TABLE `cheques` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`party_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`direction` varchar(32) NOT NULL,
	`number` varchar(255) NOT NULL,
	`bank` varchar(255) NOT NULL,
	`amount` bigint NOT NULL,
	`cheque_date` bigint NOT NULL,
	`status` varchar(32) NOT NULL DEFAULT 'pending',
	`account_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`cleared_at` bigint,
	`bounced_at` bigint,
	`bounce_reason` varchar(255),
	`note` varchar(255),
	`created_at` bigint NOT NULL,
	`version` bigint NOT NULL DEFAULT 1,
	`updated_at` bigint NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `cheques_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `businesses` ADD `payment_details` varchar(255);--> statement-breakpoint
ALTER TABLE `businesses` ADD `payment_qr` longblob;--> statement-breakpoint
ALTER TABLE `parties` ADD `area` varchar(255);--> statement-breakpoint
ALTER TABLE `parties` ADD `reminders_off` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `parties` ADD `last_reminded_at` bigint;--> statement-breakpoint
ALTER TABLE `cheques` ADD CONSTRAINT `cheques_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cheques` ADD CONSTRAINT `cheques_party_id_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cheques` ADD CONSTRAINT `cheques_account_id_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE no action ON UPDATE no action;