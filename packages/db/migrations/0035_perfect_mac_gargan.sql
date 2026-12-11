ALTER TABLE `businesses` ADD `starting_balances_date` integer;--> statement-breakpoint
ALTER TABLE `loans` ADD `starting_owed` integer DEFAULT 0 NOT NULL;