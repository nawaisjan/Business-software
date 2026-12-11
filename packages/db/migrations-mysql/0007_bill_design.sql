ALTER TABLE `businesses` ADD `bill_header` varchar(255);--> statement-breakpoint
ALTER TABLE `businesses` ADD `bill_footer` mediumtext;--> statement-breakpoint
ALTER TABLE `businesses` ADD `bill_language` varchar(32) DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `bill_show_logo` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `bill_show_balance` boolean DEFAULT true NOT NULL;