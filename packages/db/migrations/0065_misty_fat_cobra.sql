ALTER TABLE `businesses` ADD `fbr_mode` text DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE `units` ADD `fbr_uom` text;--> statement-breakpoint
ALTER TABLE `tax_types` ADD `fbr_sale_type` text;--> statement-breakpoint
ALTER TABLE `tax_types` ADD `fbr_sro_schedule_no` text;--> statement-breakpoint
ALTER TABLE `tax_types` ADD `fbr_sro_item_serial_no` text;--> statement-breakpoint
ALTER TABLE `sales` ADD `fbr_status` text;--> statement-breakpoint
ALTER TABLE `sales` ADD `fbr_error` text;--> statement-breakpoint
ALTER TABLE `sales` ADD `fbr_sent_at` integer;