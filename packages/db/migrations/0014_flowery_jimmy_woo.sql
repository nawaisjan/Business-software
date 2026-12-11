CREATE TABLE `held_bills` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`screen` text NOT NULL,
	`party_name` text,
	`item_count` integer NOT NULL,
	`total` integer NOT NULL,
	`data` text NOT NULL,
	`held_by` text,
	`held_by_name` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`held_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `held_bills_business_screen_idx` ON `held_bills` (`business_id`,`screen`);