-- Each item's old "second unit" becomes its first pack (plans/research/items-and-stock.md).
-- The pack reuses the item's id, so every till and the server make the same row and sync sees no duplicate.
INSERT INTO item_packings (id, business_id, item_id, unit_id, factor, created_at, version, updated_at)
SELECT id, business_id, id, secondary_unit_id, unit_conversion_factor, created_at, 1, updated_at
FROM items
WHERE secondary_unit_id IS NOT NULL AND unit_conversion_factor >= 2;
