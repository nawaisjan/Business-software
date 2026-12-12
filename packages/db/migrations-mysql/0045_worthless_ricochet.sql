ALTER TABLE `sales` ADD `voided_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `sales` ADD `void_reason` varchar(32);--> statement-breakpoint
ALTER TABLE `sales` ADD `void_note` varchar(255);--> statement-breakpoint
ALTER TABLE `sales` ADD `remade_from_sale_id` varchar(255);--> statement-breakpoint
ALTER TABLE `sales` ADD CONSTRAINT `sales_voided_by_users_id_fk` FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;