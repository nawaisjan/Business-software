-- Full-text search (FTS5) for items and parties: plans/research/search.md.
-- SQLite only; MariaDB uses FULLTEXT indexes in Phase 3 behind the same core functions.
-- Each index row shares its rowid with the source row, and triggers keep the two in step
-- whatever writes the table. Phones are stored as all their digits plus the national form
-- without the leading 0 / 92, so "300 123", "0300123" and "+92300…" all find 0300 1234567.
CREATE VIRTUAL TABLE `items_fts` USING fts5(name, sku, category, tokenize = 'unicode61 remove_diacritics 2', prefix = '1 2 3');
--> statement-breakpoint
CREATE VIRTUAL TABLE `parties_fts` USING fts5(name, phone, address, tokenize = 'unicode61 remove_diacritics 2', prefix = '1 2 3');
--> statement-breakpoint
CREATE TRIGGER `items_fts_insert` AFTER INSERT ON `items` BEGIN
  INSERT INTO `items_fts` (rowid, name, sku, category) VALUES (new.rowid, new.name, coalesce(new.sku, ''), coalesce(new.category, ''));
END;
--> statement-breakpoint
CREATE TRIGGER `items_fts_update` AFTER UPDATE OF `name`, `sku`, `category` ON `items` BEGIN
  DELETE FROM `items_fts` WHERE rowid = old.rowid;
  INSERT INTO `items_fts` (rowid, name, sku, category) VALUES (new.rowid, new.name, coalesce(new.sku, ''), coalesce(new.category, ''));
END;
--> statement-breakpoint
CREATE TRIGGER `items_fts_delete` AFTER DELETE ON `items` BEGIN
  DELETE FROM `items_fts` WHERE rowid = old.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER `parties_fts_insert` AFTER INSERT ON `parties` BEGIN
  INSERT INTO `parties_fts` (rowid, name, phone, address)
  SELECT new.rowid, new.name,
    d || ' ' || CASE WHEN d LIKE '92%' AND length(d) = 12 THEN substr(d, 3) WHEN d LIKE '0%' THEN substr(d, 2) ELSE d END,
    coalesce(new.address, '')
  FROM (SELECT replace(replace(replace(replace(replace(coalesce(new.phone, ''), ' ', ''), '-', ''), '+', ''), '(', ''), ')', '') AS d);
END;
--> statement-breakpoint
CREATE TRIGGER `parties_fts_update` AFTER UPDATE OF `name`, `phone`, `address` ON `parties` BEGIN
  DELETE FROM `parties_fts` WHERE rowid = old.rowid;
  INSERT INTO `parties_fts` (rowid, name, phone, address)
  SELECT new.rowid, new.name,
    d || ' ' || CASE WHEN d LIKE '92%' AND length(d) = 12 THEN substr(d, 3) WHEN d LIKE '0%' THEN substr(d, 2) ELSE d END,
    coalesce(new.address, '')
  FROM (SELECT replace(replace(replace(replace(replace(coalesce(new.phone, ''), ' ', ''), '-', ''), '+', ''), '(', ''), ')', '') AS d);
END;
--> statement-breakpoint
CREATE TRIGGER `parties_fts_delete` AFTER DELETE ON `parties` BEGIN
  DELETE FROM `parties_fts` WHERE rowid = old.rowid;
END;
--> statement-breakpoint
-- Backfill what's already there.
INSERT INTO `items_fts` (rowid, name, sku, category) SELECT rowid, name, coalesce(sku, ''), coalesce(category, '') FROM `items`;
--> statement-breakpoint
INSERT INTO `parties_fts` (rowid, name, phone, address)
SELECT rowid, name,
  d || ' ' || CASE WHEN d LIKE '92%' AND length(d) = 12 THEN substr(d, 3) WHEN d LIKE '0%' THEN substr(d, 2) ELSE d END,
  coalesce(address, '')
FROM (SELECT rowid, name, address, replace(replace(replace(replace(replace(coalesce(phone, ''), ' ', ''), '-', ''), '+', ''), '(', ''), ')', '') AS d FROM `parties`);
