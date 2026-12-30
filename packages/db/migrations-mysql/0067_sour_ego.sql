ALTER TABLE `items` MODIFY COLUMN `min_wholesale_qty` decimal(18,3);--> statement-breakpoint
ALTER TABLE `items` MODIFY COLUMN `opening_stock` decimal(18,3) NOT NULL DEFAULT 0;--> statement-breakpoint
ALTER TABLE `items` MODIFY COLUMN `min_stock_alert` decimal(18,3);--> statement-breakpoint
ALTER TABLE `units` ADD `decimals` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Units that are weighed or measured sell in parts (plans/research/selling-in-parts.md); the rest stay whole.
UPDATE `units` SET `decimals` = 3 WHERE LOWER(TRIM(`name`)) IN ('kg','kgs','kilo','kilogram','kilograms','litre','liter','litres','liters','ltr','ton','tons','tonne','maund','mann','gallon');--> statement-breakpoint
UPDATE `units` SET `decimals` = 2 WHERE LOWER(TRIM(`name`)) IN ('meter','metre','meters','metres','mtr','feet','foot','ft','gaz','yard','yards');
