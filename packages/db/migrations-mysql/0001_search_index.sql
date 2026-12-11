-- Full-text search for items and parties on MariaDB (SQLite uses FTS5, migration 0019 there):
-- core/src/search/full-text.ts queries these with MATCH … AGAINST in boolean mode. The name-only
-- indexes rank name matches above code/phone/category/address matches (SQLite's bm25 weights).
ALTER TABLE `items` ADD FULLTEXT INDEX `items_search_idx` (`name`, `sku`, `category`);
--> statement-breakpoint
ALTER TABLE `items` ADD FULLTEXT INDEX `items_name_search_idx` (`name`);
--> statement-breakpoint
ALTER TABLE `parties` ADD FULLTEXT INDEX `parties_search_idx` (`name`, `phone`, `address`);
--> statement-breakpoint
ALTER TABLE `parties` ADD FULLTEXT INDEX `parties_name_search_idx` (`name`);
