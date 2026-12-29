ALTER TABLE `admin_settings` ADD `yearly_price` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `shop_accounts` ADD `yearly_price` bigint;--> statement-breakpoint
-- Shops now pay per year: a price already set per month carries over as 12 months.
UPDATE `admin_settings` SET `yearly_price` = `monthly_price` * 12;--> statement-breakpoint
UPDATE `shop_accounts` SET `yearly_price` = `monthly_price` * 12 WHERE `monthly_price` IS NOT NULL;
