CREATE TABLE `cheques` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`party_id` text NOT NULL,
	`direction` text NOT NULL,
	`number` text NOT NULL,
	`bank` text NOT NULL,
	`amount` integer NOT NULL,
	`cheque_date` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`account_id` text,
	`cleared_at` integer,
	`bounced_at` integer,
	`bounce_reason` text,
	`note` text,
	`created_at` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `businesses` ADD `payment_details` text;--> statement-breakpoint
ALTER TABLE `businesses` ADD `payment_qr` blob;--> statement-breakpoint
ALTER TABLE `parties` ADD `area` text;--> statement-breakpoint
ALTER TABLE `parties` ADD `reminders_off` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `parties` ADD `last_reminded_at` integer;