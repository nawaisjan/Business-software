CREATE TABLE `businesses` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name` varchar(255) NOT NULL,
	`business_type` varchar(32) NOT NULL,
	`language` varchar(32) NOT NULL DEFAULT 'en',
	`currency` varchar(255) NOT NULL DEFAULT 'PKR',
	`view_mode` varchar(32) NOT NULL DEFAULT 'simple',
	`printer_preference` varchar(32) NOT NULL DEFAULT 'a4',
	`phone` varchar(255),
	`address` varchar(255),
	`ntn` varchar(255),
	`logo` longblob,
	`default_credit_days` bigint NOT NULL DEFAULT 30,
	`created_at` bigint NOT NULL,
	CONSTRAINT `businesses_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `branches` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name` varchar(255) NOT NULL,
	`address` varchar(255),
	`created_at` bigint NOT NULL,
	CONSTRAINT `branches_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `warehouses` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`name` varchar(255) NOT NULL,
	`address` varchar(255),
	`created_at` bigint NOT NULL,
	CONSTRAINT `warehouses_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`name` varchar(255) NOT NULL,
	`phone` varchar(255),
	`role` varchar(32) NOT NULL DEFAULT 'cashier',
	`pin_hash` varchar(255) NOT NULL,
	`failed_pin_attempts` bigint NOT NULL DEFAULT 0,
	`pin_locked_until` bigint,
	`created_at` bigint NOT NULL,
	CONSTRAINT `users_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `parties` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name` varchar(255) NOT NULL,
	`phone` varchar(255),
	`type` varchar(32) NOT NULL,
	`address` varchar(255),
	`opening_balance` bigint NOT NULL DEFAULT 0,
	`credit_limit` bigint,
	`credit_days` bigint,
	`created_at` bigint NOT NULL,
	CONSTRAINT `parties_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `items` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name` varchar(255) NOT NULL,
	`sku` varchar(255),
	`category` varchar(255),
	`unit` varchar(255),
	`category_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`unit_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`secondary_unit_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`unit_conversion_factor` bigint,
	`sale_price` bigint NOT NULL,
	`purchase_price` bigint,
	`wholesale_price` bigint,
	`min_wholesale_qty` bigint,
	`opening_stock` bigint NOT NULL DEFAULT 0,
	`min_stock_alert` bigint,
	`hsn_code` varchar(255),
	`image` longblob,
	`created_at` bigint NOT NULL,
	CONSTRAINT `items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name` varchar(255) NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `categories_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `units` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name` varchar(255) NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `units_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `sale_items` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`sale_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`item_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`position` bigint NOT NULL DEFAULT 0,
	`qty` bigint NOT NULL,
	`unit_price` bigint NOT NULL,
	`line_total` bigint NOT NULL,
	`unit_cost` bigint,
	`cost_total` bigint,
	CONSTRAINT `sale_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `sales` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`invoice_number` varchar(255) NOT NULL,
	`party_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`date` bigint NOT NULL,
	`subtotal` bigint NOT NULL,
	`discount` bigint NOT NULL DEFAULT 0,
	`tax` bigint NOT NULL DEFAULT 0,
	`total` bigint NOT NULL,
	`payment_status` varchar(32) NOT NULL DEFAULT 'unpaid',
	`payment_mode` varchar(32),
	`channel` varchar(32) NOT NULL DEFAULT 'invoice',
	`fbr_invoice_no` varchar(255),
	`fbr_qr_data` mediumtext,
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`sync_status` varchar(32) NOT NULL DEFAULT 'pending',
	`voided_at` bigint,
	`created_at` bigint NOT NULL,
	CONSTRAINT `sales_id` PRIMARY KEY(`id`),
	CONSTRAINT `sales_business_invoice_number_idx` UNIQUE(`business_id`,`invoice_number`)
);
--> statement-breakpoint
CREATE TABLE `purchase_items` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`purchase_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`item_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`position` bigint NOT NULL DEFAULT 0,
	`qty` bigint NOT NULL,
	`unit_cost` bigint NOT NULL,
	`line_total` bigint NOT NULL,
	CONSTRAINT `purchase_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `purchases` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`warehouse_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`bill_number` varchar(255),
	`party_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`date` bigint NOT NULL,
	`total` bigint NOT NULL,
	`payment_status` varchar(32) NOT NULL DEFAULT 'unpaid',
	`sync_status` varchar(32) NOT NULL DEFAULT 'pending',
	`created_at` bigint NOT NULL,
	CONSTRAINT `purchases_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `payments` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`party_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`direction` varchar(32) NOT NULL,
	`amount` bigint NOT NULL,
	`mode` varchar(32) NOT NULL,
	`linked_sale_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`linked_purchase_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`date` bigint NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `payments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `expenses` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`category` varchar(255) NOT NULL,
	`amount` bigint NOT NULL,
	`party_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`account_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`note` varchar(255),
	`date` bigint NOT NULL,
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`voided_at` bigint,
	`created_at` bigint NOT NULL,
	CONSTRAINT `expenses_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `account_ledger` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`account_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`amount_delta` bigint NOT NULL,
	`reason` varchar(255) NOT NULL,
	`ref_type` varchar(255),
	`ref_id` varchar(255),
	`created_at` bigint NOT NULL,
	CONSTRAINT `account_ledger_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `accounts` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`name` varchar(255) NOT NULL,
	`type` varchar(32) NOT NULL,
	`opening_balance` bigint NOT NULL DEFAULT 0,
	`created_at` bigint NOT NULL,
	CONSTRAINT `accounts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `stock_ledger` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`warehouse_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`item_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`change_qty` bigint NOT NULL,
	`reason` varchar(32) NOT NULL,
	`ref_type` varchar(255),
	`ref_id` varchar(255),
	`value_delta` bigint NOT NULL DEFAULT 0,
	`created_at` bigint NOT NULL,
	CONSTRAINT `stock_ledger_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `ledger_events` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`party_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`amount_delta` bigint NOT NULL,
	`ref_type` varchar(255),
	`ref_id` varchar(255),
	`device_id` varchar(255),
	`note` varchar(255),
	`created_at` bigint NOT NULL,
	CONSTRAINT `ledger_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `sync_queue` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`entity_type` varchar(255) NOT NULL,
	`entity_id` varchar(255) NOT NULL,
	`payload` mediumtext NOT NULL,
	`status` varchar(32) NOT NULL DEFAULT 'pending',
	`retries` bigint NOT NULL DEFAULT 0,
	`created_at` bigint NOT NULL,
	CONSTRAINT `sync_queue_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `number_series` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`doc_type` varchar(255) NOT NULL,
	`device_code` varchar(255) NOT NULL,
	`next_number` bigint NOT NULL DEFAULT 1,
	`created_at` bigint NOT NULL,
	CONSTRAINT `number_series_id` PRIMARY KEY(`id`),
	CONSTRAINT `number_series_business_doc_device_idx` UNIQUE(`business_id`,`doc_type`,`device_code`)
);
--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`user_id` varchar(255),
	`user_name` varchar(255),
	`device_code` varchar(255),
	`action` varchar(255) NOT NULL,
	`entity_type` varchar(255),
	`entity_id` varchar(255),
	`summary` varchar(255) NOT NULL,
	`details` mediumtext,
	`created_at` bigint NOT NULL,
	CONSTRAINT `audit_log_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user_drafts` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`user_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`version` bigint NOT NULL,
	`data` mediumtext NOT NULL,
	`updated_at` bigint NOT NULL,
	CONSTRAINT `user_drafts_id` PRIMARY KEY(`id`),
	CONSTRAINT `user_drafts_business_user_idx` UNIQUE(`business_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `sale_return_items` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`return_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`sale_item_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`item_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`position` bigint NOT NULL DEFAULT 0,
	`qty` bigint NOT NULL,
	`refund` bigint NOT NULL,
	`restock` boolean NOT NULL,
	`cost_total` bigint,
	CONSTRAINT `sale_return_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `sale_returns` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`warehouse_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`return_number` varchar(255) NOT NULL,
	`sale_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`party_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`date` bigint NOT NULL,
	`total` bigint NOT NULL,
	`refund_method` varchar(32) NOT NULL,
	`account_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`reason` varchar(255),
	`exchange_sale_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` bigint NOT NULL,
	CONSTRAINT `sale_returns_id` PRIMARY KEY(`id`),
	CONSTRAINT `sale_returns_business_number_idx` UNIQUE(`business_id`,`return_number`)
);
--> statement-breakpoint
CREATE TABLE `purchase_return_items` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`return_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`purchase_item_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`item_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`position` bigint NOT NULL DEFAULT 0,
	`qty` bigint NOT NULL,
	`amount` bigint NOT NULL,
	CONSTRAINT `purchase_return_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `purchase_returns` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`branch_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`warehouse_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`return_number` varchar(255) NOT NULL,
	`purchase_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`party_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`date` bigint NOT NULL,
	`total` bigint NOT NULL,
	`refund_method` varchar(32) NOT NULL,
	`account_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`reason` varchar(255),
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` bigint NOT NULL,
	CONSTRAINT `purchase_returns_id` PRIMARY KEY(`id`),
	CONSTRAINT `purchase_returns_business_number_idx` UNIQUE(`business_id`,`return_number`)
);
--> statement-breakpoint
CREATE TABLE `held_bills` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`screen` varchar(255) NOT NULL,
	`party_name` varchar(255),
	`item_count` bigint NOT NULL,
	`total` bigint NOT NULL,
	`data` mediumtext NOT NULL,
	`held_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`held_by_name` varchar(255),
	`created_at` bigint NOT NULL,
	CONSTRAINT `held_bills_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `shifts` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`business_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`device_code` varchar(255) NOT NULL,
	`cash_account_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`opened_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`opened_by_name` varchar(255),
	`opened_at` bigint NOT NULL,
	`opening_counted` bigint NOT NULL,
	`opening_expected` bigint NOT NULL,
	`closed_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`closed_by_name` varchar(255),
	`closed_at` bigint,
	`closing_counted` bigint,
	`closing_expected` bigint,
	`difference` bigint,
	`note` varchar(255),
	`created_at` bigint NOT NULL,
	CONSTRAINT `shifts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `branches` ADD CONSTRAINT `branches_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `warehouses` ADD CONSTRAINT `warehouses_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `warehouses` ADD CONSTRAINT `warehouses_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `users` ADD CONSTRAINT `users_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `users` ADD CONSTRAINT `users_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `parties` ADD CONSTRAINT `parties_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `items` ADD CONSTRAINT `items_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `items` ADD CONSTRAINT `items_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `items` ADD CONSTRAINT `items_unit_id_units_id_fk` FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `items` ADD CONSTRAINT `items_secondary_unit_id_units_id_fk` FOREIGN KEY (`secondary_unit_id`) REFERENCES `units`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `categories` ADD CONSTRAINT `categories_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `units` ADD CONSTRAINT `units_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_items` ADD CONSTRAINT `sale_items_sale_id_sales_id_fk` FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_items` ADD CONSTRAINT `sale_items_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales` ADD CONSTRAINT `sales_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales` ADD CONSTRAINT `sales_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales` ADD CONSTRAINT `sales_party_id_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales` ADD CONSTRAINT `sales_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD CONSTRAINT `purchase_items_purchase_id_purchases_id_fk` FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD CONSTRAINT `purchase_items_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_warehouse_id_warehouses_id_fk` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_party_id_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_party_id_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_linked_sale_id_sales_id_fk` FOREIGN KEY (`linked_sale_id`) REFERENCES `sales`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_linked_purchase_id_purchases_id_fk` FOREIGN KEY (`linked_purchase_id`) REFERENCES `purchases`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_party_id_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_account_id_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `account_ledger` ADD CONSTRAINT `account_ledger_account_id_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `account_ledger` ADD CONSTRAINT `account_ledger_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `accounts` ADD CONSTRAINT `accounts_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `accounts` ADD CONSTRAINT `accounts_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stock_ledger` ADD CONSTRAINT `stock_ledger_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stock_ledger` ADD CONSTRAINT `stock_ledger_warehouse_id_warehouses_id_fk` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stock_ledger` ADD CONSTRAINT `stock_ledger_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ledger_events` ADD CONSTRAINT `ledger_events_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ledger_events` ADD CONSTRAINT `ledger_events_party_id_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `number_series` ADD CONSTRAINT `number_series_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `audit_log` ADD CONSTRAINT `audit_log_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_drafts` ADD CONSTRAINT `user_drafts_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_drafts` ADD CONSTRAINT `user_drafts_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_return_items` ADD CONSTRAINT `sale_return_items_return_id_sale_returns_id_fk` FOREIGN KEY (`return_id`) REFERENCES `sale_returns`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_return_items` ADD CONSTRAINT `sale_return_items_sale_item_id_sale_items_id_fk` FOREIGN KEY (`sale_item_id`) REFERENCES `sale_items`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_return_items` ADD CONSTRAINT `sale_return_items_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD CONSTRAINT `sale_returns_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD CONSTRAINT `sale_returns_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD CONSTRAINT `sale_returns_warehouse_id_warehouses_id_fk` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD CONSTRAINT `sale_returns_sale_id_sales_id_fk` FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD CONSTRAINT `sale_returns_party_id_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD CONSTRAINT `sale_returns_account_id_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD CONSTRAINT `sale_returns_exchange_sale_id_sales_id_fk` FOREIGN KEY (`exchange_sale_id`) REFERENCES `sales`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_returns` ADD CONSTRAINT `sale_returns_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_return_items` ADD CONSTRAINT `purchase_return_items_return_id_purchase_returns_id_fk` FOREIGN KEY (`return_id`) REFERENCES `purchase_returns`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_return_items` ADD CONSTRAINT `purchase_return_items_purchase_item_id_purchase_items_id_fk` FOREIGN KEY (`purchase_item_id`) REFERENCES `purchase_items`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_return_items` ADD CONSTRAINT `purchase_return_items_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD CONSTRAINT `purchase_returns_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD CONSTRAINT `purchase_returns_branch_id_branches_id_fk` FOREIGN KEY (`branch_id`) REFERENCES `branches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD CONSTRAINT `purchase_returns_warehouse_id_warehouses_id_fk` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD CONSTRAINT `purchase_returns_purchase_id_purchases_id_fk` FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD CONSTRAINT `purchase_returns_party_id_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD CONSTRAINT `purchase_returns_account_id_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_returns` ADD CONSTRAINT `purchase_returns_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `held_bills` ADD CONSTRAINT `held_bills_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `held_bills` ADD CONSTRAINT `held_bills_held_by_users_id_fk` FOREIGN KEY (`held_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `shifts` ADD CONSTRAINT `shifts_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `shifts` ADD CONSTRAINT `shifts_cash_account_id_accounts_id_fk` FOREIGN KEY (`cash_account_id`) REFERENCES `accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `shifts` ADD CONSTRAINT `shifts_opened_by_users_id_fk` FOREIGN KEY (`opened_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `shifts` ADD CONSTRAINT `shifts_closed_by_users_id_fk` FOREIGN KEY (`closed_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `sale_items_sale_idx` ON `sale_items` (`sale_id`);--> statement-breakpoint
CREATE INDEX `sale_items_item_idx` ON `sale_items` (`item_id`);--> statement-breakpoint
CREATE INDEX `expenses_business_date_idx` ON `expenses` (`business_id`,`date`);--> statement-breakpoint
CREATE INDEX `stock_ledger_item_warehouse_idx` ON `stock_ledger` (`item_id`,`warehouse_id`);--> statement-breakpoint
CREATE INDEX `stock_ledger_ref_idx` ON `stock_ledger` (`ref_type`,`ref_id`);--> statement-breakpoint
CREATE INDEX `audit_log_business_created_idx` ON `audit_log` (`business_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `sale_return_items_return_idx` ON `sale_return_items` (`return_id`);--> statement-breakpoint
CREATE INDEX `sale_return_items_sale_item_idx` ON `sale_return_items` (`sale_item_id`);--> statement-breakpoint
CREATE INDEX `sale_returns_exchange_sale_idx` ON `sale_returns` (`exchange_sale_id`);--> statement-breakpoint
CREATE INDEX `sale_returns_sale_idx` ON `sale_returns` (`sale_id`);--> statement-breakpoint
CREATE INDEX `purchase_return_items_return_idx` ON `purchase_return_items` (`return_id`);--> statement-breakpoint
CREATE INDEX `purchase_return_items_purchase_item_idx` ON `purchase_return_items` (`purchase_item_id`);--> statement-breakpoint
CREATE INDEX `purchase_returns_purchase_idx` ON `purchase_returns` (`purchase_id`);--> statement-breakpoint
CREATE INDEX `held_bills_business_screen_idx` ON `held_bills` (`business_id`,`screen`);--> statement-breakpoint
CREATE INDEX `shifts_business_device_idx` ON `shifts` (`business_id`,`device_code`,`closed_at`);