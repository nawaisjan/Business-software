ALTER TABLE `units` ADD `decimals` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Units that are weighed or measured sell in parts (plans/research/selling-in-parts.md); the rest stay whole.
UPDATE `units` SET `decimals` = 3 WHERE LOWER(TRIM(`name`)) IN ('kg','kgs','kilo','kilogram','kilograms','litre','liter','litres','liters','ltr','ton','tons','tonne','maund','mann','gallon');--> statement-breakpoint
UPDATE `units` SET `decimals` = 2 WHERE LOWER(TRIM(`name`)) IN ('meter','metre','meters','metres','mtr','feet','foot','ft','gaz','yard','yards');
