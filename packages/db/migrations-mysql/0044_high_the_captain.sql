CREATE TABLE `payment_links` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`party_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`entry_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`sale_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`purchase_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`amount` bigint NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `payment_links_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `payment_links` ADD CONSTRAINT `payment_links_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_links` ADD CONSTRAINT `payment_links_party_id_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_links` ADD CONSTRAINT `payment_links_entry_id_ledger_events_id_fk` FOREIGN KEY (`entry_id`) REFERENCES `ledger_events`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_links` ADD CONSTRAINT `payment_links_sale_id_sales_id_fk` FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_links` ADD CONSTRAINT `payment_links_purchase_id_purchases_id_fk` FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `payment_links_party_idx` ON `payment_links` (`party_id`);