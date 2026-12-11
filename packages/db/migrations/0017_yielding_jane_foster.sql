CREATE TABLE `shifts` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`device_code` text NOT NULL,
	`cash_account_id` text NOT NULL,
	`opened_by` text,
	`opened_by_name` text,
	`opened_at` integer NOT NULL,
	`opening_counted` integer NOT NULL,
	`opening_expected` integer NOT NULL,
	`closed_by` text,
	`closed_by_name` text,
	`closed_at` integer,
	`closing_counted` integer,
	`closing_expected` integer,
	`difference` integer,
	`note` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cash_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`opened_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`closed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `shifts_business_device_idx` ON `shifts` (`business_id`,`device_code`,`closed_at`);