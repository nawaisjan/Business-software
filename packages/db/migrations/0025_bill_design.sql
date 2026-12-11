ALTER TABLE `businesses` ADD `bill_header` text;--> statement-breakpoint
ALTER TABLE `businesses` ADD `bill_footer` text;--> statement-breakpoint
ALTER TABLE `businesses` ADD `bill_language` text DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `bill_show_logo` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `bill_show_balance` integer DEFAULT true NOT NULL;