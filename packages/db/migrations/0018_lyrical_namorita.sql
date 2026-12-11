ALTER TABLE `businesses` ADD `default_credit_days` integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE `parties` ADD `credit_days` integer;