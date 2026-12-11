CREATE TABLE `sync_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`pulled_seq` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
INSERT INTO `sync_state` (`id`, `pulled_seq`) VALUES (1, 0);
--> statement-breakpoint
-- Outbox rows written before this version carry no data and were never pushed (no server
-- existed yet); connecting a shop to the cloud queues all of its rows afresh.
DELETE FROM `sync_queue`;
--> statement-breakpoint
ALTER TABLE `sync_queue` ADD `data` text NOT NULL;--> statement-breakpoint
ALTER TABLE `sync_queue` ADD `seen_seq` integer NOT NULL;
