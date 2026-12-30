ALTER TABLE `businesses` ADD `track_formula` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `items` ADD `composition` mediumtext;--> statement-breakpoint
ALTER TABLE `items` ADD `formula` mediumtext;