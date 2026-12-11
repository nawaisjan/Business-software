ALTER TABLE `businesses` ADD `starting_balances_date` bigint;--> statement-breakpoint
ALTER TABLE `loans` ADD `starting_owed` bigint DEFAULT 0 NOT NULL;