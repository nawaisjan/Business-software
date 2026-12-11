CREATE TABLE `manual_journals` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`number` text NOT NULL,
	`date` integer NOT NULL,
	`note` text NOT NULL,
	`created_by` text,
	`voided_at` integer,
	`void_reason` text,
	`created_at` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `manual_journals_business_date_idx` ON `manual_journals` (`business_id`,`date`);--> statement-breakpoint
ALTER TABLE `businesses` ADD `accountant_tools` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `books_closed_through` integer;--> statement-breakpoint
ALTER TABLE `businesses` ADD `books_closed_at` integer;