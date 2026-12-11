CREATE TABLE `manual_journals` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`number` varchar(255) NOT NULL,
	`date` bigint NOT NULL,
	`note` varchar(255) NOT NULL,
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`voided_at` bigint,
	`void_reason` varchar(255),
	`created_at` bigint NOT NULL,
	`version` bigint NOT NULL DEFAULT 1,
	`updated_at` bigint NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `manual_journals_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `businesses` ADD `accountant_tools` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `books_closed_through` bigint;--> statement-breakpoint
ALTER TABLE `businesses` ADD `books_closed_at` bigint;--> statement-breakpoint
ALTER TABLE `manual_journals` ADD CONSTRAINT `manual_journals_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `manual_journals` ADD CONSTRAINT `manual_journals_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `manual_journals_business_date_idx` ON `manual_journals` (`business_id`,`date`);