CREATE TABLE `stock_totals` (
	`item_id` text NOT NULL,
	`warehouse_id` text NOT NULL,
	`business_id` text NOT NULL,
	`qty` integer NOT NULL,
	`value` integer NOT NULL,
	PRIMARY KEY(`item_id`, `warehouse_id`, `business_id`)
);
--> statement-breakpoint
CREATE INDEX `stock_totals_business_idx` ON `stock_totals` (`business_id`);