CREATE TABLE `admin_activity` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`at` bigint NOT NULL,
	`admin_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`admin_name` varchar(100) NOT NULL,
	`action` varchar(40) NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`summary` varchar(500) NOT NULL,
	CONSTRAINT `admin_activity_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `admin_backup_codes` (
	`admin_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`code_hash` char(64) NOT NULL,
	`used_at` bigint,
	CONSTRAINT `admin_backup_codes_admin_id_code_hash_pk` PRIMARY KEY(`admin_id`,`code_hash`)
);
--> statement-breakpoint
CREATE TABLE `admin_sessions` (
	`token_hash` char(64) NOT NULL,
	`admin_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`created_at` bigint NOT NULL,
	`last_seen_at` bigint NOT NULL,
	`revoked_at` bigint,
	CONSTRAINT `admin_sessions_token_hash` PRIMARY KEY(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `admin_settings` (
	`id` int NOT NULL,
	`trial_days` int NOT NULL DEFAULT 14,
	`warning_days` int NOT NULL DEFAULT 7,
	`auto_stop` boolean NOT NULL DEFAULT false,
	`monthly_price` bigint NOT NULL DEFAULT 0,
	`how_to_pay` varchar(1000) NOT NULL DEFAULT '',
	`whatsapp` varchar(20) NOT NULL DEFAULT '',
	CONSTRAINT `admin_settings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `admins` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name` varchar(100) NOT NULL,
	`email` varchar(254) NOT NULL,
	`role` varchar(16) NOT NULL,
	`password_hash` varchar(255),
	`totp_secret` varchar(255),
	`totp_last_step` int NOT NULL DEFAULT 0,
	`failed_attempts` int NOT NULL DEFAULT 0,
	`locked_until` bigint,
	`created_at` bigint NOT NULL,
	`archived_at` bigint,
	CONSTRAINT `admins_id` PRIMARY KEY(`id`),
	CONSTRAINT `admins_email_idx` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `one_time_links` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`token_hash` char(64) NOT NULL,
	`kind` varchar(16) NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`admin_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`shop_name` varchar(255),
	`owner_name` varchar(255),
	`login` varchar(254),
	`created_at` bigint NOT NULL,
	`expires_at` bigint NOT NULL,
	`used_at` bigint,
	CONSTRAINT `one_time_links_id` PRIMARY KEY(`id`),
	CONSTRAINT `one_time_links_token_idx` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `shop_accounts` (
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`trial_ends_on` char(10),
	`paid_until` char(10),
	`monthly_price` bigint,
	`stopped_at` bigint,
	`stop_reason` varchar(200),
	`created_at` bigint NOT NULL,
	CONSTRAINT `shop_accounts_business_id` PRIMARY KEY(`business_id`)
);
--> statement-breakpoint
CREATE TABLE `shop_notes` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`text` varchar(1000) NOT NULL,
	`admin_name` varchar(100) NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `shop_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `shop_payments` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`amount` bigint NOT NULL,
	`method` varchar(16) NOT NULL,
	`months` int NOT NULL,
	`covers_from` char(10) NOT NULL,
	`covers_to` char(10) NOT NULL,
	`previous_paid_until` char(10),
	`note` varchar(300),
	`cancels` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`admin_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`admin_name` varchar(100) NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `shop_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `shop_payments_cancels_idx` UNIQUE(`cancels`)
);
--> statement-breakpoint
ALTER TABLE `device_tokens` ADD `app_version` varchar(20);--> statement-breakpoint
ALTER TABLE `admin_activity` ADD CONSTRAINT `admin_activity_admin_id_admins_id_fk` FOREIGN KEY (`admin_id`) REFERENCES `admins`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `admin_activity` ADD CONSTRAINT `admin_activity_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `admin_backup_codes` ADD CONSTRAINT `admin_backup_codes_admin_id_admins_id_fk` FOREIGN KEY (`admin_id`) REFERENCES `admins`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `admin_sessions` ADD CONSTRAINT `admin_sessions_admin_id_admins_id_fk` FOREIGN KEY (`admin_id`) REFERENCES `admins`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `one_time_links` ADD CONSTRAINT `one_time_links_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `one_time_links` ADD CONSTRAINT `one_time_links_admin_id_admins_id_fk` FOREIGN KEY (`admin_id`) REFERENCES `admins`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `shop_accounts` ADD CONSTRAINT `shop_accounts_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `shop_notes` ADD CONSTRAINT `shop_notes_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `shop_payments` ADD CONSTRAINT `shop_payments_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `shop_payments` ADD CONSTRAINT `shop_payments_admin_id_admins_id_fk` FOREIGN KEY (`admin_id`) REFERENCES `admins`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `admin_activity_at_idx` ON `admin_activity` (`at`);--> statement-breakpoint
CREATE INDEX `admin_activity_business_idx` ON `admin_activity` (`business_id`,`at`);--> statement-breakpoint
CREATE INDEX `admin_sessions_admin_idx` ON `admin_sessions` (`admin_id`);--> statement-breakpoint
CREATE INDEX `shop_notes_business_idx` ON `shop_notes` (`business_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `shop_payments_business_idx` ON `shop_payments` (`business_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `shop_payments_created_idx` ON `shop_payments` (`created_at`);