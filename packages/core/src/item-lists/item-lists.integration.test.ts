import { describe, it, expect, beforeEach } from "vitest";
import { businesses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { updateItem } from "../inventory/update-item";
import { archiveItemListEntry, listItemList, saveItemListEntry } from "./item-lists";

describe("item lists: categories, brands, units (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "wholesale" });
    businessId = business!.id;
  });

  it("adds, lists A→Z and keeps each shop's lists apart", async () => {
    const other = await insertRow(db, businesses, { name: "Other", businessType: "retail" });
    await saveItemListEntry(db, businessId, { kind: "brands", name: "  Tapal   Danedar " });
    await saveItemListEntry(db, businessId, { kind: "brands", name: "Lipton" });
    await saveItemListEntry(db, other.id, { kind: "brands", name: "Theirs" });
    const rows = await listItemList(db, businessId, "brands");
    expect(rows.map((r) => r.name)).toEqual(["Lipton", "Tapal Danedar"]);
  });

  it("refuses an empty name and a duplicate (case and spaces ignored), archived ones included", async () => {
    await expect(saveItemListEntry(db, businessId, { kind: "units", name: "  " })).rejects.toThrow();
    const box = await saveItemListEntry(db, businessId, { kind: "units", name: "Box" });
    await expect(saveItemListEntry(db, businessId, { kind: "units", name: " box " })).rejects.toThrow("already exists");
    await archiveItemListEntry(db, businessId, { kind: "units", id: box.id, archived: true });
    await expect(saveItemListEntry(db, businessId, { kind: "units", name: "BOX" })).rejects.toThrow("Restore it instead");
    // The same name in another list is fine.
    await expect(saveItemListEntry(db, businessId, { kind: "brands", name: "Box" })).resolves.toBeTruthy();
  });

  it("renames in place, so items keep pointing at it; renaming to its own name in new case works", async () => {
    const cat = await saveItemListEntry(db, businessId, { kind: "categories", name: "Tea" });
    const item = await insertRow(db, items, { businessId, name: "Chai", salePrice: 100, categoryId: cat.id });
    const renamed = await saveItemListEntry(db, businessId, { kind: "categories", id: cat.id, name: "TEA" });
    expect(renamed.id).toBe(cat.id);
    expect(renamed.name).toBe("TEA");
    expect(item.categoryId).toBe(cat.id);
  });

  it("allows one level of parent categories and refuses loops", async () => {
    const grocery = await saveItemListEntry(db, businessId, { kind: "categories", name: "Grocery" });
    const tea = await saveItemListEntry(db, businessId, { kind: "categories", name: "Tea", parentId: grocery.id });
    expect(tea.parentId).toBe(grocery.id);
    // Under a child → refused (one level only).
    await expect(saveItemListEntry(db, businessId, { kind: "categories", name: "Green tea", parentId: tea.id })).rejects.toThrow(
      "already inside",
    );
    // Itself → refused.
    await expect(
      saveItemListEntry(db, businessId, { kind: "categories", id: grocery.id, name: "Grocery", parentId: grocery.id }),
    ).rejects.toThrow("inside itself");
    // A parent going under another category → refused.
    const food = await saveItemListEntry(db, businessId, { kind: "categories", name: "Food" });
    await expect(
      saveItemListEntry(db, businessId, { kind: "categories", id: grocery.id, name: "Grocery", parentId: food.id }),
    ).rejects.toThrow("has categories inside it");
    // Moving back to the top level.
    const top = await saveItemListEntry(db, businessId, { kind: "categories", id: tea.id, name: "Tea", parentId: null });
    expect(top.parentId).toBeNull();
  });

  it("refuses a parent from another shop or an archived one", async () => {
    const other = await insertRow(db, businesses, { name: "Other", businessType: "retail" });
    const theirs = await saveItemListEntry(db, other.id, { kind: "categories", name: "Theirs" });
    await expect(saveItemListEntry(db, businessId, { kind: "categories", name: "Tea", parentId: theirs.id })).rejects.toThrow(
      "no longer exists",
    );
    const old = await saveItemListEntry(db, businessId, { kind: "categories", name: "Old" });
    await archiveItemListEntry(db, businessId, { kind: "categories", id: old.id, archived: true });
    await expect(saveItemListEntry(db, businessId, { kind: "categories", name: "Tea", parentId: old.id })).rejects.toThrow(
      "no longer exists",
    );
  });

  it("archives and restores; a parent with active children and a child of an archived parent are refused", async () => {
    const grocery = await saveItemListEntry(db, businessId, { kind: "categories", name: "Grocery" });
    const tea = await saveItemListEntry(db, businessId, { kind: "categories", name: "Tea", parentId: grocery.id });
    await expect(archiveItemListEntry(db, businessId, { kind: "categories", id: grocery.id, archived: true })).rejects.toThrow(
      "first",
    );
    await archiveItemListEntry(db, businessId, { kind: "categories", id: tea.id, archived: true });
    const archived = await archiveItemListEntry(db, businessId, { kind: "categories", id: grocery.id, archived: true });
    expect(archived.archivedAt).not.toBeNull();
    await expect(archiveItemListEntry(db, businessId, { kind: "categories", id: tea.id, archived: false })).rejects.toThrow(
      "Restore “Grocery” first",
    );
    await archiveItemListEntry(db, businessId, { kind: "categories", id: grocery.id, archived: false });
    const restored = await archiveItemListEntry(db, businessId, { kind: "categories", id: tea.id, archived: false });
    expect(restored.archivedAt).toBeNull();
    // Still listed while archived (old items show the name).
    expect(await listItemList(db, businessId, "categories")).toHaveLength(2);
  });

  it("an item can only take a brand or category of its own shop, and can clear its brand", async () => {
    const other = await insertRow(db, businesses, { name: "Other", businessType: "retail" });
    const theirs = await saveItemListEntry(db, other.id, { kind: "brands", name: "Theirs" });
    const mine = await saveItemListEntry(db, businessId, { kind: "brands", name: "Mine" });
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 100 });
    const base = { name: "Cup", salePrice: 1 };
    await expect(updateItem(db, { businessId }, item.id, { ...base, brandId: theirs.id })).rejects.toThrow("no longer exists");
    expect((await updateItem(db, { businessId }, item.id, { ...base, brandId: mine.id })).brandId).toBe(mine.id);
    expect((await updateItem(db, { businessId }, item.id, { ...base, brandId: null })).brandId).toBeNull();
  });
});
