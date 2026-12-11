ALTER TABLE `expenses` ADD `account_id` text REFERENCES accounts(id);--> statement-breakpoint
ALTER TABLE `expenses` ADD `note` text;--> statement-breakpoint
ALTER TABLE `expenses` ADD `created_by` text REFERENCES users(id);--> statement-breakpoint
ALTER TABLE `expenses` ADD `voided_at` integer;--> statement-breakpoint
CREATE INDEX `expenses_business_date_idx` ON `expenses` (`business_id`,`date`);