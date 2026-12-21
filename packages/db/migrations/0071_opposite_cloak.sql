ALTER TABLE `sync_state` ADD `queueing` integer DEFAULT false NOT NULL;
--> statement-breakpoint
-- A till that has pulled from the shop online goes on queueing. Any other shop was never online (or
-- its first upload hadn't finished): what waits goes, and going online queues every row afresh.
UPDATE `sync_state` SET `queueing` = 1 WHERE `pulled_seq` > 0;
--> statement-breakpoint
DELETE FROM `sync_queue` WHERE NOT EXISTS (SELECT 1 FROM `sync_state` WHERE `queueing` = 1);
