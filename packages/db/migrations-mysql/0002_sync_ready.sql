-- Sync-ready data (plans/research/sync-ready-data.md): edit stamps, devices, PIN lockouts per device.
-- The outbox is desktop-only (no sync_queue on the server).
CREATE TABLE `devices` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`code` varchar(255) NOT NULL,
	`name` varchar(255) NOT NULL,
	`created_at` bigint NOT NULL,
	`version` bigint NOT NULL DEFAULT 1,
	`updated_at` bigint NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `devices_id` PRIMARY KEY(`id`),
	CONSTRAINT `devices_business_code_idx` UNIQUE(`business_id`,`code`)
);
--> statement-breakpoint
CREATE TABLE `pin_lockouts` (
	`user_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`failed_attempts` bigint NOT NULL,
	`locked_until` bigint,
	CONSTRAINT `pin_lockouts_user_id` PRIMARY KEY(`user_id`)
);
--> statement-breakpoint
DROP TABLE `sync_queue`;--> statement-breakpoint
ALTER TABLE `businesses` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `branches` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `branches` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `branches` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `warehouses` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `warehouses` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `warehouses` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `users` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `parties` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `parties` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `parties` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `items` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `items` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `items` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `categories` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `categories` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `categories` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `units` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `units` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `units` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `sales` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `purchases` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchases` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `purchases` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `expenses` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `expenses` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `expenses` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `accounts` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `accounts` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `accounts` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `shifts` ADD `version` bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `shifts` ADD `updated_at` bigint NOT NULL;--> statement-breakpoint
ALTER TABLE `shifts` ADD `updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `devices` ADD CONSTRAINT `devices_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pin_lockouts` ADD CONSTRAINT `pin_lockouts_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
UPDATE `businesses` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `branches` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `warehouses` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `users` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `parties` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `items` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `categories` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `units` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `sales` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `purchases` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `expenses` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `accounts` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `sale_returns` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `purchase_returns` SET `updated_at` = `created_at`;--> statement-breakpoint
UPDATE `shifts` SET `updated_at` = `created_at`;--> statement-breakpoint
INSERT INTO `pin_lockouts` (`user_id`, `failed_attempts`, `locked_until`)
SELECT `id`, `failed_pin_attempts`, `pin_locked_until` FROM `users` WHERE `failed_pin_attempts` > 0 OR `pin_locked_until` IS NOT NULL;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `failed_pin_attempts`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `pin_locked_until`;--> statement-breakpoint
ALTER TABLE `sales` DROP COLUMN `sync_status`;--> statement-breakpoint
ALTER TABLE `purchases` DROP COLUMN `sync_status`;