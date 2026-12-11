-- Sync-ready data (plans/research/sync-ready-data.md): edit stamps on editable tables, devices,
-- device-local PIN lockouts, and the outbox reshaped for the SQLite sync triggers (sync-triggers.ts).
CREATE TABLE `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE UNIQUE INDEX `devices_business_code_idx` ON `devices` (`business_id`,`code`);--> statement-breakpoint
CREATE TABLE `this_device` (
	`device_id` text PRIMARY KEY NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE TABLE `pin_lockouts` (
	`user_id` text PRIMARY KEY NOT NULL,
	`failed_attempts` integer NOT NULL,
	`locked_until` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
ALTER TABLE `businesses` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `branches` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `branches` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `branches` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `warehouses` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `warehouses` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `warehouses` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `users` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `parties` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `parties` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `parties` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `items` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `items` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `items` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `categories` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `categories` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `categories` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `units` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `units` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `units` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `sales` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `purchases` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchases` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchases` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `expenses` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `expenses` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `expenses` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `accounts` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `accounts` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `accounts` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `shifts` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `shifts` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `shifts` ADD `updated_by` text;
--> statement-breakpoint
-- Existing rows: last edited when created.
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
-- Every existing install is till A (its number series already say A).
INSERT INTO `devices` (`id`, `business_id`, `code`, `name`, `created_at`, `version`, `updated_at`)
SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + abs(random()) % 4, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))), `id`, 'A', 'Till A', CAST(unixepoch('subsec') * 1000 AS INTEGER), 1, CAST(unixepoch('subsec') * 1000 AS INTEGER) FROM `businesses`;--> statement-breakpoint
INSERT INTO `this_device` (`device_id`)
SELECT d.`id` FROM `devices` d JOIN `businesses` b ON b.`id` = d.`business_id` ORDER BY b.`created_at`, b.`id` LIMIT 1;--> statement-breakpoint
-- Wrong-PIN lockouts move to the device-local table.
INSERT INTO `pin_lockouts` (`user_id`, `failed_attempts`, `locked_until`)
SELECT `id`, `failed_pin_attempts`, `pin_locked_until` FROM `users` WHERE `failed_pin_attempts` > 0 OR `pin_locked_until` IS NOT NULL;
--> statement-breakpoint
-- The old outbox and per-row sync status were never used.
DROP TABLE `sync_queue`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `failed_pin_attempts`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `pin_locked_until`;--> statement-breakpoint
ALTER TABLE `sales` DROP COLUMN `sync_status`;--> statement-breakpoint
ALTER TABLE `purchases` DROP COLUMN `sync_status`;
--> statement-breakpoint
CREATE TABLE `sync_queue` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`table_name` text NOT NULL,
	`row_id` text NOT NULL,
	`op` text NOT NULL,
	`changed` text,
	`created_at` integer NOT NULL
);
