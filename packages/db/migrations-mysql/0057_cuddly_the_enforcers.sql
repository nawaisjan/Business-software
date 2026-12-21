CREATE TABLE `stock_totals` (
	`item_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`warehouse_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`qty` bigint NOT NULL,
	`value` bigint NOT NULL,
	CONSTRAINT `stock_totals_item_id_warehouse_id_business_id_pk` PRIMARY KEY(`item_id`,`warehouse_id`,`business_id`)
);
--> statement-breakpoint
CREATE INDEX `stock_totals_business_idx` ON `stock_totals` (`business_id`);