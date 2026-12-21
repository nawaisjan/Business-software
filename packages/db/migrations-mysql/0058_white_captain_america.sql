CREATE TABLE `sync_same_work` (
	`device_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`kind` varchar(16) NOT NULL,
	`ref_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	CONSTRAINT `sync_same_work_device_id_kind_ref_id_pk` PRIMARY KEY(`device_id`,`kind`,`ref_id`)
);
--> statement-breakpoint
ALTER TABLE `ledger_events` ADD `replaces_id` varchar(255);