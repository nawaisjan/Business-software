CREATE TABLE `sync_cleanups` (
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`old_seq` bigint NOT NULL,
	`mark_seq` bigint NOT NULL,
	`mark_at` bigint NOT NULL,
	`row_count` bigint NOT NULL,
	`byte_count` bigint NOT NULL,
	`checked_at` bigint NOT NULL,
	CONSTRAINT `sync_cleanups_business_id` PRIMARY KEY(`business_id`)
);
--> statement-breakpoint
ALTER TABLE `sync_devices` ADD `pulled_seq` bigint DEFAULT 0 NOT NULL;