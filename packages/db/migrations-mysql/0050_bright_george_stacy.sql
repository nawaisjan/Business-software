CREATE TABLE `fbr_attempts` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`sale_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`env` varchar(16) NOT NULL,
	`step` varchar(16) NOT NULL,
	`request` mediumtext NOT NULL,
	`http_status` int,
	`response` mediumtext,
	`outcome` varchar(16) NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `fbr_attempts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `fbr_keys` (
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`env` varchar(16) NOT NULL,
	`secret` varchar(1024) NOT NULL,
	`last4` char(4) NOT NULL,
	`created_at` bigint NOT NULL,
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `fbr_keys_business_id_env_pk` PRIMARY KEY(`business_id`,`env`)
);
--> statement-breakpoint
ALTER TABLE `businesses` ADD `fbr_mode` varchar(32) DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE `units` ADD `fbr_uom` varchar(255);--> statement-breakpoint
ALTER TABLE `tax_types` ADD `fbr_sale_type` varchar(255);--> statement-breakpoint
ALTER TABLE `tax_types` ADD `fbr_sro_schedule_no` varchar(255);--> statement-breakpoint
ALTER TABLE `tax_types` ADD `fbr_sro_item_serial_no` varchar(255);--> statement-breakpoint
ALTER TABLE `sales` ADD `fbr_status` varchar(32);--> statement-breakpoint
ALTER TABLE `sales` ADD `fbr_error` mediumtext;--> statement-breakpoint
ALTER TABLE `sales` ADD `fbr_sent_at` bigint;--> statement-breakpoint
ALTER TABLE `fbr_attempts` ADD CONSTRAINT `fbr_attempts_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fbr_keys` ADD CONSTRAINT `fbr_keys_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fbr_keys` ADD CONSTRAINT `fbr_keys_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `fbr_attempts_sale_idx` ON `fbr_attempts` (`business_id`,`sale_id`);