-- A medicine's formula joins the item search (plans/research/shop-types.md, 1b; SQLite: migration 0076).
-- The name-only index stays as it is, so name matches still rank first.
ALTER TABLE `items` DROP INDEX `items_search_idx`;
--> statement-breakpoint
ALTER TABLE `items` ADD FULLTEXT INDEX `items_search_idx` (`name`, `sku`, `category`, `formula`);
