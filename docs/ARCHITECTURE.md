# Architecture map

Where each part of Business Suite lives, how its data moves, and what else to check when you change it. Read the section for the area you are about to touch before reading code. The code is the truth: if it disagrees with this map, follow the code and fix the map in the same branch.

Last checked against the code: 2026-12-22 (main at `a4b7347`, plus the wrong-date fix).

## The whole picture

```
 Desktop till (Electron)                      Online (Hostinger, one Node process)
 ┌──────────────────────────┐                 ┌───────────────────────────────────────┐
 │ screens (packages/app)    │                 │ apps/server (Fastify)                 │
 │   └ window.api ── IPC ──┐ │                 │   /api/<channel> ─┐  /sync/* /auth/*  │
 │ electron/handlers.ts    │ │                 │                   │  /admin-api/*     │
 │   └ service.call ───────┘ │                 │   service.call ───┘                   │
 │ core (business rules)     │                 │   core (same code)                    │
 │ SQLite + triggers         │ ── push/pull ──▶│   MariaDB + triggers                  │
 │   └ sync_queue (outbox)   │ ◀──────────────  │     └ sync_changes (change log)       │
 └──────────────────────────┘                 │ serves: web app at /, Admin at /admin/ │
 Web browser: same screens, window.api ─ HTTPS ─▶ /api/<channel> (no local database)    │
                                              └───────────────────────────────────────┘
```

- **One backend for every call:** `packages/api/src/service/index.ts` (`createService(db, platform)`). Desktop IPC and server HTTP both call `service.call(channel, session, extra, args)`. It checks the permission (`packages/api/src/permissions.ts`), sets the writer context (which user and till), runs the core function, and writes the activity log.
- **One set of business rules:** `packages/core`, async and database-neutral, so the same function runs on SQLite (till) and MariaDB (server).
- **One set of screens:** `packages/app`, mounted by `apps/desktop/src` and `apps/web`. Differences between desktop and web go through `useHost()` (`packages/app/src/lib/host.tsx`).
- **A web user writes straight into MariaDB.** The server's triggers put the change in `sync_changes`, and the tills pull it. Desktop tills write to SQLite first, and sync later.

### A call, end to end (example: saving a POS sale)
1. `packages/app/src/screens/PosScreen.tsx` calls `window.api.createSale(input)`.
2. `packages/api/src/client.ts`: `createSale` → channel `salesCreate` (`"sales:create"` in `channels.ts`).
3. Desktop: `apps/desktop/electron/preload.ts` → IPC → `handlers.ts` → `service.call`. Web: `packages/api/src/http.ts` → `POST /api/sales:create` → `apps/server/src/app.ts` → `service.call`.
4. Service handler `salesCreate` → `createSale` (or `replaceSale` when editing a bill) in `packages/core/src/invoice/`.
5. Core, in **one transaction** (`withTransaction`): bill number, `sales` + `sale_items`, stock rows, khata rows, cash rows, books entry. Details below.
6. Triggers in the same transaction: the till queues the rows in `sync_queue` (once the shop is online), or the server adds them to `sync_changes`. A new `stock_ledger` row also updates `stock_totals`.
7. The screen calls `invalidateBusinessData(queryClient)` (`packages/app/src/lib/invalidate.ts`), so every list, report and the Home numbers refresh.

## Areas

### POS and bills (sales, purchases, returns)
- **Screens:** `packages/app/src/screens/PosScreen.tsx` plus `screens/pos/` (cart, payment, product browser, recent sales); `SaleScreen.tsx` (full sale form), `screens/sales/` (list, details, delete), `PurchaseScreen.tsx` plus `screens/purchases/`, `screens/returns/`. Shared bill parts are in `packages/app/src/components/` (`Bill*.tsx`, `PaymentTenders.tsx`, `InvoiceView.tsx`, `HeldBills.tsx`).
- **Core:** `packages/core/src/invoice/`: `create-sale.ts`, `replace-sale.ts` (edit = void the old bill + save a new one that `replaces_sale_id` it), `void-sale.ts`, `record-sale-payment.ts`, `settle-sale-payment.ts`, `edit-tenders.ts`, `bill-history.ts`, `create-purchase.ts`, `void-purchase.ts`, `calculate-totals.ts`. Returns are in `core/src/returns/`. Held bills (`held/`) and drafts (`drafts/`) are local to one till.
- **What a sale writes, in one transaction:** a number from `numbering/next-document-number.ts` (each till numbers on its own; `number_series` is local), `sales`, `sale_items`, a `stock_ledger` row per stocked line (`recordStockMovement` in `costing/stock-cost.ts`, which also prices the cost), `ledger_events` for credit and payments (khata), `account_ledger` for cash or bank received, and a books entry (`postJournal`).
- **If you change bills, also check:**
  - totals, tax and discounts are in `calculate-totals.ts` and `sale-discount.ts`; the screen and the printout show the same numbers (`InvoiceView.tsx`, `lib/printing.ts`, `apps/desktop/electron/printing.ts`, `pdf.ts`);
  - voided and replaced bills must stay out of every total and report (`voidedAt`, and `booksUndoneOn` in `books/post-journal.ts`);
  - a bill edit on two offline tills is settled by `keepOneSaleEdit` (`replace-sale.ts`), called from `packages/sync/src/same-work.ts`;
  - the bill's date passes `checkBillDate` (`lib/bill-date.ts`) and an open month (`books/month-lock.ts`);
  - FBR tax bills (`core/src/fbr/`, `apps/server/src/fbr.ts`) when the bill has tax;
  - returns read `get-returnable-sale.ts`; exchange credit is in `list-open-exchange-credits.ts`.

### Items and stock
- **Screens:** `ItemsScreen.tsx`, `ItemDetailScreen.tsx` (+ `item-detail/`), `StockScreen.tsx`, `BulkEditScreen.tsx`, `BulkImportScreen.tsx`, `BarcodeGeneratorScreen.tsx`, `screens/transfers/`.
- **Core:** `packages/core/src/inventory/` (create, update, bulk, packings, codes, images, adjust, transfers), `costing/stock-cost.ts` (average cost and stock value), `import/import-items.ts`.
- **Data:** `stock_ledger` is append-only: stock is the sum of its rows. `stock_totals` (local) keeps that sum ready per item and warehouse, rounded to 3 decimals (quantities can be parts, like 1.5 kg). Triggers fill it on SQLite and MariaDB (`packages/db/src/sync-triggers*.ts`). The SQL that checks and rebuilds it is in `packages/db/src/stock-totals.ts`. Both are run at startup on the till and once a day on the server (`apps/server/src/main.ts`).
- **Every list loads the whole item list:** `listItemsWithStock` (`inventory/list-items-with-stock.ts`, channel `itemsList`). There is no paging yet, and photos are left out (`get-item-image.ts` loads one on demand).
- **If you change stock, also check:**
  - write stock only through `recordStockMovement` / `recordStockChange`; anything else misses cost and value;
  - corrections are new rows (`undo-stock-movement.ts`, `void-stock-adjustment.ts`), never updates;
  - transfers between branches (`stock-transfers.ts`): sent, received, returned and written-off amounts, and `settleTransfer` / `undoWriteOff` for the same transfer received on two devices;
  - stock value in the books (`books/stock-adjustment.ts`) and reports (`reports/get-stock-summary.ts`, `get-item-ledger.ts`);
  - cashiers never get purchase prices (`withoutCosts` in the service).
- **Batch and expiry** (`../plans/research/batches-and-expiry.md`): on when the shop has `businesses.track_batches` and the item `items.has_batch`.
  - **Code:** `inventory/batches.ts` (`itemsNeedingBatch`, `batchFor` for stock coming in, `checkBatchOf` for stock going out, `listItemBatches`, `updateBatch`), `inventory/expiry.ts` (the month as printed, "expires soon"); screens `components/BatchFields.tsx`, `screens/item-detail/ItemBatches.tsx`.
  - **Data:** `item_batches` (editable) holds number and expiry; `stock_ledger.batch_id` and `purchase_items.batch_id` point to it. A batch's stock is the sum of its ledger rows; rows without one are the item's "No batch" stock. Costing stays one average per item.
  - **Same batch on two tills:** a new batch's id is fixed from item, number (any case) and expiry, so two offline tills make one row.
  - **Stock going out picks batches** (`batchPartsOut`, `recordStockOut`): earliest expiry first, then "No batch" stock. A sale never takes an expired or stopped batch and refuses when only such stock is left (expiry is checked against the bill date); transfers, write-offs and supplier returns may take any batch (a supplier return takes the batch of its purchase line). A customer return goes back into the batches its bill sold from (`recordStockBack`). One row per batch; a line's cost is the sum. Bills show each batch (`getSaleDetail` lines `batches`, `LineBatches` in `BillParts.tsx`).
  - **Expiry report and alerts:** `reports/get-expiry-report.ts` (Reports → Expiry report, shown while the shop tracks batches; batches still in stock that have expired or expire within 30/60/90 days, valued at the item's average cost, with the supplier it was last bought from). The Home/bell alert kind `expiry` counts medicines from the same report. `unsellableStock` (in `batches.ts`) gives each item's `cantSell` in `listItemsWithStock`: POS shows and checks only the sellable rest and refuses a tap on an item with nothing sellable left.
  - **Old tills:** a till that doesn't know `item_batches` stops on it, so the switch turns on only when every till runs `BATCHES_APP_VERSION` or later (`apps/server/src/old-tills.ts`; a till asks the server at `/auth/old-tills`).
  - **If you write stock rows for a batch item:** stock going out goes through `recordStockOut` (it picks the batches and refuses expired stock on a sale); carry `batchId`, and copy it on every reversal (void, undo, delete).

- **Medicine formula** (`../plans/research/shop-types.md`, 1b): on when the shop has `businesses.track_formula`.
  - **Data:** `items.composition` (JSON `[{salt, strength}]`) and `items.formula` (words, e.g. "Paracetamol 500mg + Caffeine 65mg"). Write both only through `compositionFields` / `compositionColumns` (`inventory/formula.ts`): it tidies, keeps the shop's spelling of each salt and fills the words. No salt table: the Formula list (`listSalts`, `renameSalt`) is worked out from the items.
  - **Search:** `formula` is in `items_fts` (SQLite) and `items_search_idx` (MariaDB). A new search column means rebuilding both (migrations `0076_formula_search.sql` / `0065_formula_search.sql`).
  - **Code:** pure helpers in `inventory/formula-text.ts` (`parseFormula`, `formulaText`, `sameFormula` for "other brands"); screens `components/ItemFormulaField.tsx` (item form), `ItemFormula.tsx` (grey line under the name), `SaltListSettings.tsx` (Settings → Items), `screens/item-detail/SameFormulaCard.tsx`; POS offers another brand when one is out of stock (`PosScreen.tsx`). Excel import/export has a Formula column.

- **Selling in parts** (`../plans/research/selling-in-parts.md`, step 2): 1.5 kg, 2.25 meter.
  - **Data:** quantity columns are `quantity()` (SQLite integer column holding 1.5 as is; MariaDB `DECIMAL(18,3)`). `units.decimals` (0–3) says how many decimals a unit takes; new units start from `suggestUnitDecimals(name)` (`inventory/unit-decimals.ts`, the same list as migrations `0077` / `0067`).
  - **Rules:** `assertQtyFitsUnits` (`inventory/qty-rules.ts`) in every document that moves stock; a unit can't take fewer decimals, and an item can't move to a unit with fewer, once its stock has parts (`hasFinerStock`).
  - **Screens:** `useUnitDecimals()` (`lib/item-lists.ts`) tells `QtyStepper` whether a line takes parts; Settings → Items → Units has "Sell in parts". On the register, adding an item whose unit takes parts (tap or scan, not a pack) opens `screens/pos/LooseQty.tsx` (quick ¼ ½ 1 Kg buttons or a typed amount) before the line goes on the bill; `putLine` in `PosScreen.tsx` adds the amount. Its "By rupees" switch sells money's worth ("Rs 100 ki cheeni"): `qtyForAmount` (`inventory/unit-decimals.ts`) gives the weight (never more than paid for) and a price a few paisa above the item's so the line is exactly the amount; never below the price, so `saleSetsPrices` lets a cashier do it. Such a line is `byAmount` on the register and never merges with more of the item. **Packs can hold parts** (1 Thaan = 22.5 Gaz): `item_packings.factor` and every line's `unit_factor` are `quantity()` columns (DECIMAL(18,3) on MariaDB); `setItemPacks` refuses a pack finer than the item's unit (`packTooFineMessage`), `hasFinerStock` counts active packs too (unless the same save replaces them), and `pricedPerPack` / `packBreakdown` count whole packs in thousandths, never with `%` on floats.

- **Today's rates** (`../plans/research/kiryana.md`, K1): Items → ⋯ → Today's rates (`screens/RatesScreen.tsx`, route `/items/rates`). Many sale prices at once, typed or moved by Rs / % with rounding (`movedPrice`, `inventory/move-price.ts`), then print (receipt paper, bill language) or WhatsApp the list. Saving calls `changeRates` (`inventory/change-rates.ts`): the price this till's branch sells at (the branch's own price in `item_branches` when it has one, else the item's); each row carries the price the screen showed, and a row changed since is skipped, so the toast's Undo never overwrites a newer change. Audited as `items.rates`. No new table: a price-history table was left out because older desktop apps stop syncing on a table they don't know.

### Shop type and feature switches
- **Code:** shop types in `BUSINESS_TYPES` / `ONBOARDING_BUSINESS_TYPES` (`packages/types/src/enums.ts`); each sign-up type has a preset in `packages/core/src/onboarding/business-presets.ts` (starting categories, units, sample lines and `features` it suggests). Changing the type later: `settings/update-shop-type.ts` (changes no switch; optionally adds only the missing preset categories and units). Screens: `components/ShopTypePicker.tsx` (sign-up and Settings → Profile), `components/FeaturesSettings.tsx` (Settings → Features, one `Switch` per feature).
- **Rule:** sign-up only marks switches "Good for your shop"; it never turns one on. Pairing has no app-version check, so a switch on from day one could reach an older till.
- **Reading a switch on a screen:** `useFeature("trackBatches")` (`packages/app/src/lib/features.ts`).
- **A new feature switch:** add it to `SHOP_FEATURES`, `updateStockSettingsSchema`, `updateStockSettings` and its audit names in the service, the presets that suggest it, `GROUPS` and `SAVE` in `FeaturesSettings.tsx`, and gate it on every till's app version if old tills can't handle it (see batches).

### Khata (parties, payments, cheques)
- **Screens:** `PartiesScreen.tsx` + `screens/parties/`, `PartiesImportScreen.tsx`, `ChequesScreen.tsx`, `components/PartyCreditPanel.tsx`, `PaymentReminder.tsx`.
- **Core:** `packages/core/src/ledger/`: `record-party-payment.ts` (also edit and `keepOnePaymentEdit`), `bill-matching.ts` (which bills a payment settles), `cheques.ts` (clear, bounce, charges, `keepOneClearing`), `credit-limit.ts`, `get-party-balance.ts`, `list-parties-with-balance.ts`. Statements: `reports/get-party-statement.ts`, `books/statements.ts`.
- **Data:** `ledger_events` is append-only; + means they owe us. A balance is `SUM(amount)`. A correction is a reversal row (`refType: "reversal"`, `refId` → the original). An edited payment sets `replaces_id`, so the same edit on two devices can be found.
- **If you change khata, also check:** the money side (`account_ledger`) and the books entry move together with the khata row; `UNDONE_TYPES` in the statement code; bill matching after a payment edit or delete (`deletions/`); the sale details page (it shows what a payment settled).

### Cash and bank
- **Screens:** `CashBankScreen.tsx` + `screens/cash-bank/`, `ExpensesScreen.tsx`, `ShiftScreen.tsx`.
- **Core:** `packages/core/src/accounts/` (balances, transfers, money entries), `expenses/`, `shifts/`.
- **Data:** `account_ledger` is append-only; a balance is the sum. Every row has `refType` + `refId` back to its document.

### Books (accounting)
- **Screens:** `screens/reports/` and the settings cards (`BooksSettingsCard.tsx`), `StartingBalancesScreen.tsx`.
- **Core:** `packages/core/src/books/`: `post-journal.ts` (the only way to write `journal_entries` + `journal_lines`; it refuses an entry that doesn't balance), `chart.ts` (which account a line goes to), `month-lock.ts` (closed months refuse new entries; `undoDate` for two devices), `trial-balance.ts`, `statements.ts`, `periods.ts`, `starting-balances.ts`, `more-reports.ts`, `sales-tax-report.ts`.
- **How it is written:** books entries are made automatically by the same transaction that saves the document. `postJournal` can build its lines from the ledger rows just written (`fromLedgers`). Undo is `reverseJournal` (opposite lines), never a delete.
- **If you change books, also check:** the debits and credits still balance for every document type; a voided document's entry is reversed; reports read `booksUndoneOn`; the month lock; the "books-…" query keys are refreshed (`lib/invalidate.ts` does this for all of them).

### Reports and Home
- **Screens:** `HomeScreen.tsx`, `screens/reports/` (grouped card page; keep that layout).
- **Core:** `packages/core/src/reports/`, `dashboard/`, `books/more-reports.ts`, `alerts/`.
- **If you change a report:** leave out voided and replaced bills; scope by `businessId` (and branch where the screen filters by one); keep any period working (`lib/date-range.ts` on screens).

### Sync (tills ⇄ server)
- **Code:** `packages/sync/src/`: `protocol.ts` (shapes and paths), `client.ts` (till: `syncNow` = push then pull, `bootstrap` for a new till, first upload), `server.ts` (`applyPush` with per-field later-edit-wins, `readChanges`, `currentStatus`, snapshot, restore detection), `same-work.ts`, `history.ts`. The till's loop: `apps/desktop/electron/sync.ts`. The server routes: `apps/server/src/app.ts` (`/sync/push`, `/sync/pull`, `/sync/status`, `/sync/snapshot`, `/sync/check`).
- **Tables:** every table is listed in `packages/db/src/sync-tables.ts` as editable, append or local. Synced tables go parents first; child rows without `business_id` are in `SYNC_OWNERS`. Triggers are generated from the live columns (`sync-triggers.ts` for SQLite, `sync-triggers-mysql.ts` for MariaDB), so a new column syncs by itself.
- **Flow:**
  1. A till writes. Its triggers add the row to `sync_queue`, but only once the shop is online (`sync_state.queueing`).
  2. Push: the server applies the rows. Its triggers number them per business in `sync_changes` (under the `sync_counters` lock).
  3. Pull: before reading, the server settles same work (`settleSameWork`). The till then applies the changes and moves its cursor (`sync_state.pulled_seq` + `pulled_row_id`).
  4. If the server was put back from an older backup, `wasRestored` (using `sync_devices.sent_seq`) answers `restored`, and the till sends the whole shop again.
- **If you change anything a till sends or receives:** use the `sync-change` skill.

### Server, sign-in and shops
- **Code:** `apps/server/src/`:
  - `main.ts`: env, migrations, the hourly and daily jobs;
  - `app.ts`: all routes, plus static web files at `/`;
  - `auth.ts`: owner sign-up and sign-in, pairing codes, device tokens, PIN sessions;
  - `tokens.ts`, `lockout.ts`, `one-time-links.ts`, `secrets.ts`;
  - `phone-scanner.ts`;
  - `fbr.ts`;
  - `shops/standing.ts`: trial, paid, late or stopped, worked out from dates. `assertOpen` refuses a stopped shop with `shop_stopped`, and a desktop till keeps selling.
- **Server-only tables:** `packages/db/src/schema-server/index.ts`.
- **Build:** `pnpm build:online` bundles everything into `apps/server/dist/main.js` (CommonJS; no top-level await anywhere in the server, because Hostinger `require()`s the entry file).
- **Env:** `DATABASE_URL`, `PORT`, `HOST`, `TRUST_PROXY`, `TZ`, `WEB_URL`, `ADMIN_SECRET_KEY`, `ADMIN_SETUP_CODE`, `ADMIN_HOST`, `SUPPORT_PIN_KEY`, `FBR_SECRET_KEY`, `FBR_SERVER_IP` (see `main.ts`).

### Admin panel (our team only)
- **Code:** `apps/admin/src/pages/` (shops, payments, computers, PIN help, activity, team, settings), the contract `packages/api/src/admin.ts`, the server side `apps/server/src/admin/` (`routes.ts`, `calls.ts`, its own cookie sign-in with password + phone code in `auth.ts` / `totp.ts`).
- **Rules:** English only. Never shows a shop's sales, stock, khata or customers. It is off until `ADMIN_SECRET_KEY` is set.

### Desktop shell
- **Code:** `apps/desktop/electron/`: `main.ts`, `db.ts` (opens SQLite, runs migrations), `handlers.ts` (IPC → service, plus desktop-only calls: files, printers, backups, devices), `preload.ts`, `sync.ts`, `backups.ts` (before migrations + daily), `printing.ts`, `pdf.ts`, `updates.ts`, `this-device.ts`.

### Time (a wrong computer clock)
- **Code:** `packages/types/src/clock.ts` (`now()`, `heardServerTime`, `setClock`, `clockIsWrong`). Research: `../plans/research/computer-clock.md`.
- **How it works:** `now()` = this computer's clock + the difference to the server's clock, learned from the `Date` header of the server's replies:
  - web: in `packages/api/src/http.ts`;
  - desktop: in `request()` in `apps/desktop/electron/sync.ts` (main process, so core uses it too). Its screens get the difference with the sync status (`SyncStatus.clock`), in `ClockBanner` (`components/ConnectionStatus.tsx`).
  The difference is never saved, because a dead clock battery is wrong by a different amount after each start. Under 2 minutes counts as right. Offline, a desktop clock earlier than the last sync shows the warning too.
- **The server never sets a difference,** so there `now()` is `Date.now()`.

### Database and migrations
- One schema, written for SQLite in `packages/db/src/schema/`. The MariaDB schema `schema-mysql/` is generated from it. Migrations: `packages/db/migrations/` (SQLite, latest `0072`) and `migrations-mysql/` (latest `0059`). Follow the `db-change` skill. Never edit or delete a committed migration.

## Danger list: if you change X, also check Y

| If you change… | Also check… |
|---|---|
| A table or column | the `db-change` skill: both migrations, `sync-tables.ts`, the MariaDB schema test, and whether old tills (older app versions) still sync |
| Anything two offline devices can both do (void, edit, clear, receive, close a month) | the `sync-change` skill and `same-work.ts`: does it need a `noteSameEdit` / `noteSameRow` case and a settle step? |
| A ledger (`stock_ledger`, `ledger_events`, `account_ledger`, journal) | append-only: corrections are reversal rows; balances, reports and the books all read the sums |
| Stock writes | `recordStockMovement` only; `stock_totals` and item value follow by themselves; transfers; `batchId` on batch items and on their reversals |
| A new synced table | old tills stop on a table they don't know: gate the feature on every till's app version (`apps/server/src/old-tills.ts`) |
| A document's total or tax | the screen, printout, PDF, FBR payload, books entry and reports all agree |
| Voiding or editing a document | its books entry is reversed, it leaves reports, khata bill matching, sale details history |
| A new API call | `channels.ts`, `permissions.ts`, the service handler, `client.ts`, `audit()` if sensitive; it runs on both desktop and web |
| A screen that saves business data | `invalidateBusinessData` (or the right query keys), loading/empty/error states, all 4 locale files |
| Server routes, env or startup | `pnpm build:online` still builds; no top-level await; `/health`; the `release-check` skill |
| Sign-in, tokens or shop standing | a stopped shop's desktop till still sells; `shop_stopped` vs `device_signed_out` |
| Dates or "today" | use `now()` (`packages/types/src/clock.ts`), never `Date.now()`, for dates people see; keep `Date.now()` for technical stamps (`created_at` defaults, `updated_at`, `deviceTime`), which the server corrects itself |
| The item list | every list screen loads all items; keep it fast with thousands of items (photos stay out) |
| A button inside a form (item form, packs, formula rows) | the design-system `Button` has no default `type`, so it submits the form: helper buttons need `type="button"` |
| A quantity column, or code that totals quantities | quantities can be parts (1.5 kg, at most 3 decimals): use `quantity()` from the schema `_helpers` (MariaDB `DECIMAL(18,3)`, never `bigint`, which silently rounds 1.5 to 2), take quantities through `lineQuantity` / `stockQuantity` (`validation/quantity.ts`), round sums to 3 decimals (`ROUND(SUM(…), 3)` in SQL, `roundQty` in code: SQLite adds them as floats), and check a new document's lines with `assertQtyFitsUnits` (`inventory/qty-rules.ts`): the item's unit decides how many decimals (`units.decimals`, 0 = whole numbers; no unit = whole) |
| Which columns item search reads | rebuild both `items_fts` (SQLite) and `items_search_idx` (MariaDB) in custom migrations, and test search on both |
