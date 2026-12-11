ALTER TABLE `sale_returns` ADD `exchange_sale_id` text REFERENCES sales(id);--> statement-breakpoint
CREATE INDEX `sale_returns_exchange_sale_idx` ON `sale_returns` (`exchange_sale_id`);