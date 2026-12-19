import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test, expect, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";

/**
 * The register at the fixed sizes we design for (plan §5.12): a 1366×768 laptop, a 1920×1080
 * monitor and a 1024×768 tablet, plus the component gallery. A fresh shop is set up through the
 * real onboarding, then filled with the same sample items every run.
 */
const desktop = path.resolve(__dirname, "..");
const electronPath = createRequire(path.join(desktop, "package.json"))("electron") as unknown as string;

let app: ElectronApplication;
let page: Page;
let userData: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  userData = mkdtempSync(path.join(tmpdir(), "bs-screens-"));
  const { VITE_DEV_SERVER_URL: _dev, ...env } = process.env;
  app = await electron.launch({
    executablePath: electronPath,
    // A fake camera, so the scan button shows whether or not this computer's camera is available.
    args: [path.join(desktop, "dist-electron", "main.js"), `--user-data-dir=${userData}`, "--use-fake-device-for-media-stream"],
    env: { ...env, TZ: "Asia/Karachi" } as Record<string, string>,
    cwd: desktop,
  });
  page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  await setUpShop(page);
  await seedItems(page);
});

test.afterAll(async () => {
  await app?.close();
  rmSync(userData, { recursive: true, force: true });
});

/**
 * Exactly this page size on any screen. Sizing the window alone isn't enough: macOS keeps a window
 * inside the screen, so on a laptop "1920×1080" came out a few pixels shorter on some runs.
 */
async function resize(width: number, height: number) {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w!, h!), [width, height]);
  await page.setViewportSize({ width, height });
  await page.waitForFunction(([w, h]) => window.innerWidth === w && window.innerHeight === h, [width, height]);
}

async function go(route: string) {
  await page.evaluate((r) => (window.location.hash = r), route);
  await page.waitForTimeout(300);
}

/** Pictures decoded and fonts ready, so nothing pops in after the shot. */
async function settled() {
  await page.waitForFunction(() => document.fonts.status === "loaded" && [...document.images].every((i) => i.complete));
  await page.waitForTimeout(200);
}

async function setUpShop(p: Page) {
  // Two screens: the shop and owner's name, then the PIN (the desktop also offers joining an online shop).
  await expect(p.getByRole("button", { name: "Connect to your shop" })).toBeVisible();
  await p.getByLabel(/Shop name/).fill("Screenshot Shop");
  await p.getByText("Pharmacy", { exact: true }).click();
  await p.getByLabel(/Your name/).fill("Owner");
  await p.keyboard.press("Enter");
  const pin = async () => {
    for (const d of "1234") await p.getByRole("button", { name: d, exact: true }).click();
  };
  await pin();
  await p.getByRole("button", { name: "Continue" }).click();
  await pin();
  await p.getByRole("button", { name: "Create my shop" }).click();
  // Straight to Home, logged in; the recovery code is asked for there.
  await p.getByRole("button", { name: "Show my code" }).click();
  await p.getByRole("button", { name: "I've saved it" }).click();
  await expect(p.getByRole("button", { name: "Show my code" })).toHaveCount(0);
  await expect(p.locator("main")).toBeVisible();
}

/** Same items every run: some with pictures, low and out of stock, three categories, pinned favourites. */
async function seedItems(p: Page) {
  await p.evaluate(async () => {
    const api = window.api;
    // No print dialog when a sale is completed.
    await api.saveDeviceSettings({ ...(await api.getDeviceSettings()), autoPrintReceipt: false });
    const picture = (hue: number) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 200;
      const c = canvas.getContext("2d")!;
      c.fillStyle = `hsl(${hue} 60% 85%)`;
      c.fillRect(0, 0, 200, 200);
      c.fillStyle = `hsl(${hue} 55% 45%)`;
      c.beginPath();
      c.arc(100, 110, 56, 0, Math.PI * 2);
      c.fill();
      return canvas.toDataURL("image/png").split(",")[1]!;
    };
    const categories: Record<string, string> = {};
    for (const name of ["Tea", "Snacks", "Household"])
      categories[name] = (await api.saveItemListEntry({ kind: "categories", name })).id;
    const items = [
      { name: "Chai Cup", price: 200, stock: 40, category: "Tea", hue: 30, pin: true },
      { name: "Green Tea Box", price: 450, stock: 12, category: "Tea", hue: 120 },
      { name: "Doodh Patti Special", price: 250, stock: 3, alert: 5, category: "Tea", pin: true },
      { name: "Rusk Packet Large", price: 180, stock: 25, category: "Snacks", hue: 45, pin: true },
      { name: "Nimko Mix 250g", price: 220, stock: 0, category: "Snacks" },
      { name: "Biscuit Family Pack", price: 350, stock: 18, category: "Snacks" },
      { name: "Surf Excel 1kg Washing Powder Family Pack", price: 650, stock: 9, category: "Household", hue: 210 },
      { name: "Dish Soap Lemon", price: 120, stock: 30, category: "Household" },
      { name: "Panadol 500mg", price: 35, stock: 140, sku: "8964000123457" },
    ];
    for (const i of items) {
      const item = await api.createItem({
        name: i.name,
        salePrice: i.price,
        openingStock: i.stock,
        minStockAlert: i.alert,
        categoryId: i.category && categories[i.category],
        sku: i.sku,
      });
      if (i.hue != null) await api.setItemImage(item.id, picture(i.hue));
      if (i.pin) await api.setItemFavourite(item.id, true);
    }
  });
  await reloadSignedIn(p);
}

/** Fresh lists after adding data straight through the API. */
async function reloadSignedIn(p: Page) {
  await p.reload();
  await p.getByRole("button", { name: /Owner/ }).first().click();
  await p.keyboard.type("1234");
  await p.keyboard.press("Enter");
  await expect(p.locator("main")).toBeVisible();
}

for (const [width, height] of [
  [1366, 768],
  [1920, 1080],
  [1024, 768],
] as const) {
  test(`register at ${width}×${height}`, async () => {
    await resize(width, height);
    await go("#/pos");
    await expect(page.getByRole("tab", { name: "Favourites" })).toBeVisible();
    await settled();
    await expect(page).toHaveScreenshot(`pos-favourites-${width}.png`);

    // A bill with two items and a discount (on narrow screens it's in the drawer).
    await page.locator("[data-pos-card]").nth(0).click();
    await page.locator("[data-pos-card]").nth(1).click();
    await page.locator("[data-pos-card]").nth(1).click();
    if (width < 1100) await page.getByRole("button", { name: /View bill/ }).click();
    await page.getByRole("button", { name: "Add discount" }).click();
    await page.getByLabel("Discount amount").fill("20");
    await page.locator("li[data-row] button[aria-pressed]").first().click();
    await settled();
    await expect(page).toHaveScreenshot(`pos-cart-${width}.png`);

    await page.keyboard.press("F9");
    await page.getByRole("button", { name: "Rs 1,000" }).click();
    await settled();
    await expect(page).toHaveScreenshot(`pos-payment-${width}.png`);

    // Leave an empty bill for the next size.
    await page.getByRole("button", { name: /Back to bill/ }).click();
    await page.getByRole("button", { name: "Clear" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Clear sale" }).click();
    if (width < 1100) await page.keyboard.press("Escape");
    await expect(page.getByText("Rs 0").first()).toBeVisible();
  });
}

test("register list view and all items", async () => {
  await resize(1366, 768);
  await go("#/pos");
  await page.getByRole("tab", { name: "All items" }).click();
  await page.getByRole("button", { name: "List" }).click();
  await settled();
  await expect(page).toHaveScreenshot("pos-list-1366.png");
  await page.getByRole("button", { name: "Cards" }).click();
});

// A bill being entered on the Sale page: the item table with an extra column switched on.
test("sale table at 1366×768", async () => {
  await resize(1366, 768);
  await go("#/sales/new");
  const search = page.getByPlaceholder(/Search an item/);
  for (const name of ["Chai Cup", "Surf Excel 1kg Washing Powder Family Pack", "Panadol 500mg"]) {
    await search.fill(name);
    // Enter adds the first match.
    await search.press("Enter");
    await expect(search).toHaveValue("");
  }
  await page.getByRole("button", { name: "Show in this list" }).click();
  const code = page.getByRole("menuitemcheckbox", { name: "Item code" });
  await code.click();
  await expect(code).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("columnheader", { name: "Item code" })).toBeVisible();
  await settled();
  // Today's date changes daily.
  await expect(page).toHaveScreenshot("sale-table-1366.png", { mask: [page.locator("input[type=date]")] });
  for (const name of ["Chai Cup", "Surf Excel", "Panadol"])
    await page.getByRole("button", { name: new RegExp(`Remove ${name}`, "i") }).click();
});

// The phone frame (plans/research/mobile-web.md): tabs, "+" and More, below the md breakpoint.
test("phone frame at 390×844", async () => {
  // The desktop window has a minimum size; the same screens are checked here at a phone's width.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setMinimumSize(320, 480));
  await resize(390, 844);
  await go("#/items");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await settled();
  await expect(page).toHaveScreenshot("phone-items-390.png");

  // A form fills the screen, its buttons fixed at the bottom.
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await settled();
  await expect(page).toHaveScreenshot("phone-form-390.png");
  await page.keyboard.press("Escape");

  // A bill being entered: its boxes fit the width, total and Save at the bottom.
  await go("#/sales/new");
  await expect(page.getByRole("button", { name: /Save sale/i })).toBeVisible();
  await settled();
  // Today's date changes daily.
  await expect(page).toHaveScreenshot("phone-sale-390.png", { mask: [page.locator("input[type=date]")] });
  // Items has its own "Add item" button; a page without one gets the "+" for creating anything.
  await go("#/reports");

  await page.getByRole("button", { name: "Create new" }).click();
  await expect(page.getByRole("dialog", { name: "Create" })).toBeVisible();
  await settled();
  await expect(page).toHaveScreenshot("phone-create-390.png");
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "More" }).click();
  await expect(page.getByRole("heading", { name: "More" })).toBeVisible();
  await settled();
  await expect(page).toHaveScreenshot("phone-more-390.png");
  // The last tap's spot would hover a card once the window is wide again.
  await page.mouse.move(0, 0);
});

test("component gallery", async () => {
  await resize(1366, 768);
  await go("#/dev/gallery");
  await expect(page.getByRole("heading", { name: "Component gallery" })).toBeVisible();
  await settled();
  // One image per section: a page-tall image would fail on every small change anywhere. Each
  // section must fit the window (768 px); a taller one is cut off.
  for (const section of await page.locator("main section[aria-label]").all()) {
    const name = (await section.getAttribute("aria-label"))!
      .toLowerCase()
      .replace(/[^a-z]+/g, "-")
      .replace(/-$/, "");
    await expect(section).toHaveScreenshot(`gallery-${name}.png`);
  }
});

test("a sale opens its details page; Print opens the bill and comes back", async () => {
  await resize(1366, 768);
  const number = await page.evaluate(async () => {
    const [items, accounts] = await Promise.all([window.api.listItems(), window.api.listAccounts()]);
    const sale = await window.api.createSale({
      partyId: null,
      date: Date.now(),
      channel: "invoice",
      items: [{ itemId: items.find((i) => i.name === "Chai Cup")!.id, qty: 2, unitPrice: 200, discountFlat: 50 }],
      payments: [{ accountId: accounts[0]!.id, amount: 350 }],
    });
    return sale.invoiceNumber;
  });
  await go("#/sales");
  await page.getByRole("button", { name: number, exact: true }).click();
  const title = page.getByRole("heading", { name: `Sale ${number}` });
  await expect(title).toBeVisible();
  await expect(page.getByRole("row", { name: /Chai Cup/ })).toContainText("Rs 350.00");
  await page.getByRole("button", { name: "Print", exact: true }).click();
  await expect(page.getByRole("button", { name: "Print Invoice" })).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(title).toBeVisible();
  await page.getByRole("button", { name: "Back to sales" }).click();
  await expect(page.getByRole("heading", { name: "Sales", exact: true })).toBeVisible();
});

test("editing a partly paid sale keeps what was paid and what is owed", async () => {
  const number = await page.evaluate(async () => {
    const [items, accounts] = await Promise.all([window.api.listItems(), window.api.listAccounts()]);
    const customer = await window.api.createParty({ name: "Ali Traders", type: "customer", openingBalance: 0 });
    const sale = await window.api.createSale({
      partyId: customer.id,
      date: Date.now(),
      channel: "invoice",
      items: [{ itemId: items.find((i) => i.name === "Chai Cup")!.id, qty: 2, unitPrice: 200 }],
      payments: [{ accountId: accounts[0]!.id, amount: 150 }],
    });
    return sale.invoiceNumber;
  });
  await reloadSignedIn(page);
  await go("#/sales");
  await page.getByRole("button", { name: number, exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("heading", { name: `Change bill ${number}` })).toBeVisible();
  await expect(page.getByLabel("Amount for payment 1")).toHaveValue("150");
  await page.getByRole("button", { name: /Save Sale/ }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByText("Ali Traders").first().click();
  await expect(page.locator("main")).toContainText("Partly paid");
  await expect(page.locator("main")).toContainText(/Still owed\s*Rs 250\.00/);
});

/** What the till says about its sync with the online shop, without a server. */
async function pretendSync(status: { state: string; message?: string }) {
  await app.evaluate(({ ipcMain }, s) => {
    const online = {
      mode: "online",
      waiting: 0,
      lastSyncedAt: Date.now(),
      upload: null,
      download: null,
      received: 0,
      server: "",
    };
    ipcMain.removeHandler("sync:status");
    ipcMain.handle("sync:status", () => ({ ...online, message: null, ...s }));
  }, status);
  await reloadSignedIn(page);
}

test("side menu: fits without scrolling, keeps Shift under POS, and holds the account", async () => {
  await resize(1366, 768);
  await reloadSignedIn(page);
  const menu = page.locator("nav").filter({ has: page.getByRole("link", { name: "POS" }) });
  await go("#/shift");
  await expect(menu.getByRole("link")).toHaveText([
    "Home",
    "POS",
    "Sale",
    "Customers",
    "Suppliers",
    "Items",
    "Purchase",
    "Expenses",
    "Cash",
    "Reports",
  ]);
  await expect(menu.getByRole("link", { name: "POS" })).toHaveClass(/bg-sidebar-active/);
  for (const height of [900, 768, 600]) {
    await resize(1366, height);
    const places = menu.locator("div").first();
    expect(await places.evaluate((el) => el.scrollHeight - el.clientHeight), `at ${height} px`).toBe(0);
  }
  await resize(1366, 768);
  await settled();
  await expect(menu).toHaveScreenshot("side-menu.png");

  // All well: a dot, and the sync details inside the menu. A problem: the badge is back on the menu itself.
  const settings = menu.getByRole("button", { name: "Settings" });
  await pretendSync({ state: "synced" });
  await expect(menu.getByText("Synced")).toHaveCount(0);
  await settings.click();
  await expect(page.getByRole("menu")).toContainText("Last synced at");
  await expect(page.getByRole("menuitem")).toHaveText(["Sync now", "Shop settings", "Change PIN", "Log out"]);
  await page.keyboard.press("Escape");
  await pretendSync({ state: "problem", message: "The server said no" });
  await expect(menu.getByRole("button", { name: "Sync problem" })).toBeVisible();

  await settings.click();
  await page.getByRole("menuitem", { name: "Shop settings" }).click();
  await expect(page).toHaveURL(/#\/settings/);
});

test("side menu: a cashier can change their PIN and log out, but not open the shop's settings", async () => {
  await page.evaluate(() => window.api.createUser({ name: "Bilal", role: "cashier", pin: "4321" }));
  await reloadSignedIn(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await page.getByRole("button", { name: /Bilal/ }).click();
  await page.keyboard.type("4321");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Sync now", "Change PIN", "Log out"]);
  await page.getByRole("menuitem", { name: "Change PIN" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("a stock keeper's bell lists low stock", async () => {
  await page.evaluate(() => window.api.logout());
  await reloadSignedIn(page);
  await page.evaluate(() => window.api.createUser({ name: "Sadiq", role: "stock_keeper", pin: "4321" }));
  await page.reload();
  await page.getByRole("button", { name: /Sadiq/ }).click();
  await page.keyboard.type("4321");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /notification|need/i }).click();
  await page.getByRole("menuitem", { name: /low/i }).click();
  await expect(page).toHaveURL(/#\/items$/);
});

test("Items figures: staff without reports see the counts, not the stock's value; the owner sees both", async () => {
  const main = page.locator("main");
  await expect(main).toContainText(/Items\s*9/);
  await expect(main).not.toContainText("Couldn't load this");
  await expect(main).not.toContainText("Stock value");
  await settled();
  await expect(page).toHaveScreenshot("items-stock-keeper-1366.png");
  // The counts still filter the list.
  await main.getByRole("button", { name: /^Out of stock/ }).click();
  await expect(page.getByRole("row", { name: /Nimko/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Green Tea/ })).toHaveCount(0);

  await page.evaluate(() => window.api.logout());
  await reloadSignedIn(page);
  await go("#/items");
  await expect(main).toContainText("Stock value");
});
