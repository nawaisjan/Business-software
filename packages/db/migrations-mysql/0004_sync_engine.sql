CREATE TABLE `sync_changes` (
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`seq` bigint NOT NULL,
	`table_name` varchar(64) NOT NULL,
	`row_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`op` varchar(8) NOT NULL,
	`changed` mediumtext,
	`data` mediumtext NOT NULL,
	`at` bigint NOT NULL,
	`device_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `sync_changes_business_id_seq_pk` PRIMARY KEY(`business_id`,`seq`)
);
--> statement-breakpoint
CREATE TABLE `sync_counters` (
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`seq` bigint NOT NULL DEFAULT 0,
	CONSTRAINT `sync_counters_business_id` PRIMARY KEY(`business_id`)
);
--> statement-breakpoint
CREATE TABLE `sync_devices` (
	`device_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`last_pushed_seq` bigint NOT NULL DEFAULT 0,
	`last_push_at` bigint,
	`last_pull_at` bigint,
	CONSTRAINT `sync_devices_device_id` PRIMARY KEY(`device_id`)
);
--> statement-breakpoint
ALTER TABLE `sync_devices` ADD CONSTRAINT `sync_devices_device_id_devices_id_fk` FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sync_devices` ADD CONSTRAINT `sync_devices_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `sync_changes_row_idx` ON `sync_changes` (`business_id`,`table_name`,`row_id`,`seq`);