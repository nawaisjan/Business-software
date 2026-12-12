ALTER TABLE `sales` ADD `voided_by` text REFERENCES users(id);--> statement-breakpoint
ALTER TABLE `sales` ADD `void_reason` text;--> statement-breakpoint
ALTER TABLE `sales` ADD `void_note` text;--> statement-breakpoint
ALTER TABLE `sales` ADD `remade_from_sale_id` text;