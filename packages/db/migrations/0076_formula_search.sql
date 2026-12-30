-- A medicine's formula joins the item search (plans/research/shop-types.md, 1b): "paracetamol" finds Panadol.
-- FTS5 can't add a column, so items_fts is made again with `formula` and filled from items.
DROP TRIGGER IF EXISTS `items_fts_insert`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `items_fts_update`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `items_fts_delete`;
--> statement-breakpoint
DROP TABLE IF EXISTS `items_fts`;
--> statement-breakpoint
CREATE VIRTUAL TABLE `items_fts` USING fts5(name, sku, category, formula, tokenize = 'unicode61 remove_diacritics 2', prefix = '1 2 3');
--> statement-breakpoint
CREATE TRIGGER `items_fts_insert` AFTER INSERT ON `items` BEGIN
  INSERT INTO `items_fts` (rowid, name, sku, category, formula) VALUES (new.rowid, new.name, coalesce(new.sku, ''), coalesce(new.category, ''), coalesce(new.formula, ''));
END;
--> statement-breakpoint
CREATE TRIGGER `items_fts_update` AFTER UPDATE OF `name`, `sku`, `category`, `formula` ON `items` BEGIN
  DELETE FROM `items_fts` WHERE rowid = old.rowid;
  INSERT INTO `items_fts` (rowid, name, sku, category, formula) VALUES (new.rowid, new.name, coalesce(new.sku, ''), coalesce(new.category, ''), coalesce(new.formula, ''));
END;
--> statement-breakpoint
CREATE TRIGGER `items_fts_delete` AFTER DELETE ON `items` BEGIN
  DELETE FROM `items_fts` WHERE rowid = old.rowid;
END;
--> statement-breakpoint
INSERT INTO `items_fts` (rowid, name, sku, category, formula) SELECT rowid, name, coalesce(sku, ''), coalesce(category, ''), coalesce(formula, '') FROM `items`;
