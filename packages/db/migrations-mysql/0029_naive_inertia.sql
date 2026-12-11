ALTER TABLE `purchases` ADD `charges` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `purchases` ADD `charges_label` varchar(255);