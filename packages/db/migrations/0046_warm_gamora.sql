ALTER TABLE `businesses` ADD `bill_show_saved` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `bill_amount_in_words` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `bill_signature_lines` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `charges` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `charges_label` text;--> statement-breakpoint
ALTER TABLE `sales` ADD `due_date` integer;