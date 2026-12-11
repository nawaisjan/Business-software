ALTER TABLE `businesses` ADD `bill_show_saved` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `bill_amount_in_words` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `bill_signature_lines` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `charges` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `charges_label` varchar(255);--> statement-breakpoint
ALTER TABLE `sales` ADD `due_date` bigint;