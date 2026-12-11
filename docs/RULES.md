# Business Suite: engineering and product rules

These rules apply to every change, by anyone (human or AI). If a rule blocks something important, raise it; don't silently break it.

---

## 1. End goal
1. **The product:** the most trusted, simplest and fastest POS, inventory and khata app for Pakistani shops. Enterprise-grade underneath, effortless on top.
2. **Who it's for:** completely non-technical shopkeepers and their staff, plus owners who want control and accountants who want correct books.
3. **What "done" means for the product:** a shop can run every day, offline, for years, without losing a rupee or an item of stock, without training, and the owner trusts every number.
4. Every decision is judged by three questions: *Is it correct? Is it simple for the user? Will it still work at 100× the data?*

## 2. Research and industry standard
1. **Research before building** (`research-feature` skill): how big players (Pakistan + international) handle the workflow, data, UI and edge cases. Save it in `plans/research/<module>.md`; reuse it.
2. Follow established standards: double-entry accounting, document flows (quote → order → invoice → credit note), sequential numbering, audit trails, FBR rules.
3. **Adopt the standard, adapt the experience:** copy the proven rules (correctness), simplify the screens (usability).
4. **Read open-source repos freely for research** (Posnic, ERPNext, Odoo, POS Awesome, NexoPOS, OSPOS, Frappe Books, FloCafe, Puntovivo, WCPOS, and others): study their workflows, data models, edge cases, validations and UX. Write what we learned in our own words in the research note, then design and write our own code.
5. **Never copy code** (or close paraphrases of it) from GPL/AGPL/SSPL/LGPL projects (Posnic, ERPNext, Odoo, NexoPOS, POS Awesome, Frappe Books). MIT/Apache code (FloCafe, Puntovivo, OSPOS with its footer rule, WCPOS app) may be reused with attribution; record it in `THIRD-PARTY-NOTICES`.
6. Closed-source apps (Vyapar, DigiKhata, OneClickPOS, Square, Shopify, Zoho, QuickBooks…) are researched through their help centers, docs, demo videos and app-store listings.

## 3. Verify, never assume
1. Before changing anything, **trace the real flow** (schema → core → handler → preload → screen → tests) and **every caller** of what you touch.
2. The code is the truth. If docs, memory or the plan disagree with the code, follow the code and report the difference.
3. Reproduce a bug before fixing it; prove the fix with a test that fails without it.
4. Never claim something works without running it. Say clearly what was not verified.

## 4. Architecture
1. **Business logic lives only in `packages/core`.** Screens, handlers and the future server call core; they never re-implement totals, stock, balances or tax.
2. **Screens talk only through the `api` interface** (`window.api` today, HTTP on the web). No Electron/Node imports in screens, so the same screens run on desktop and web.
3. **Core is database-independent in intent:** no SQLite-only tricks in business logic; the MariaDB server must be able to run the same rules.
3a. **Desktop + web parity is a product requirement.** The final product ships as desktop (SQLite, offline-first) **and** web (server + MariaDB/MySQL). Every feature is designed for both from day one: no Electron-only APIs in screens (desktop-only capabilities like printing or file dialogs go behind the `api` interface with a web equivalent), every schema change notes its MariaDB equivalent, and from Phase 3 a feature isn't done until it works on both.
4. **One way to do each thing.** Before adding a helper, component or pattern, search for an existing one and reuse or extend it.
5. **Documents and ledgers:** user-facing documents (sale, purchase, transfer, return) link to append-only ledger rows (stock, khata, cash) via `refType`/`refId`.
6. **Feature flags per business** for optional modules (locations, batches, variants, FBR, wholesale, accounting). Off = invisible.
7. **Keep it as simple as possible.** Build for today's requirement in a way that doesn't block tomorrow's; no speculative abstractions.

## 5. Data integrity (never compromised)
1. **Money is integer paisa.** No floats for money, ever. Round once, at a defined point.
2. **Ledgers are append-only.** Never UPDATE or DELETE stock, khata or cash rows. Corrections are reversal entries with a reason and the user who made them.
3. **Posted documents are not edited.** Corrections are voids, returns or credit notes; drafts can be edited freely.
4. **Every multi-row change is one transaction.** It all happens or none of it does.
5. **UUIDs for all IDs**, generated on the client; human numbers (INV-0001) are separate and never reused.
6. **Every query is scoped by business** (and location where relevant). No cross-tenant data, ever.
7. **The same number must be the same everywhere.** A balance on Home, in Khata and in a report comes from the same core function.
8. **Store what happened at the time:** cost, price, tax rate and customer name are saved on the document, not looked up from today's values.
9. **No data loss on crash or power cut:** drafts autosave; writes are durable before the UI says "Saved".

## 6. Database and migrations
1. Never edit or delete an existing migration; fix forward with a new one.
2. Additive changes first (new nullable columns, defaults). Destructive changes need a data migration plan and a backup step.
3. Index every foreign key and every column used for filtering or sorting at scale.
4. Every schema change is mirrored for MariaDB when the server exists; both run in CI.
5. A migration must work on real shop data: test on a copy of a large dataset before release.
6. The app refuses to open a database from a newer version instead of corrupting it.

## 7. UI/UX (non-negotiable)
1. **Design system only:** tokens and `packages/ui` components. No one-off colors, sizes or ad-hoc components in screens.
2. **Every screen has all states:** loading (skeleton), empty (explanation + action), error (message + retry), offline, success (toast, Undo where possible).
3. **Every action gives feedback:** buttons show loading and can't be double-clicked; saves confirm; failures show a clear message saying what to do next.
4. **Destructive actions confirm** and name exactly what will happen; prefer Undo over "Are you sure?" for safe actions.
5. **Keyboard-first for daily work:** the POS works fully without a mouse; shortcuts are shown in tooltips and in a `?` legend; Ctrl+K finds anything.
6. **Simple for non-technical users:** plain words, one main action per screen, only required fields up front, smart defaults, advanced options hidden.
7. **Consistency:** the same action looks and behaves the same everywhere (labels, icon, position, shortcut).
8. **Numbers:** tabular, right-aligned, consistent money format, clear colors for owed/owing, totals always visible.
9. **Forms:** inline validation as you type, autosaved drafts, Enter to move on, Ctrl+S to save, Esc to close, unsaved-changes guard.
10. **Accessible:** visible focus, labels on every input, WCAG AA contrast, touch targets at least 44 px on touch screens.
11. **Responsive** from 960 px to 1920 px wide; no clipped text or horizontal scroll on supported sizes.
12. **Tested with real users:** each major screen is tried by non-technical shopkeepers before release; hesitation means redesign.

## 8. Performance and scalability
1. **Speed budgets** (on a low-end PC): scan → item in bill under 50 ms; search 50k items under 100 ms; open a list under 300 ms; cold start under 2.5 s. Slower is a bug.
2. **Design for 100× data:** 100k items, 1M sales, 10k parties. No loading everything into memory except deliberate caches (the POS catalog).
3. **Lists are paginated or virtualized; search is indexed** (FTS on desktop, indexes on the server) and debounced.
4. **No full-table scans on keystrokes;** no N+1 queries; aggregate in SQL, not in JavaScript loops.
5. **Balances at scale** use snapshot tables updated in the same transaction and rebuildable from the ledger.
6. **Cache deliberately** (React Query keys per entity); after a write, refresh exactly the affected data.
7. Heavy work (reports, imports, exports, sync) runs in the background and never freezes the UI.
8. The server is stateless and horizontally scalable; every query is indexed on `(business_id, …)`.

## 9. Offline and sync
1. **The till never waits for the network.** Every sale is saved locally first.
2. Every local write that must sync adds an outbox row **in the same transaction**.
3. Sync is **idempotent** (UUIDs, no duplicates on re-send) and **resumable** (sequence numbers).
4. Ledgers never conflict; editable records use versions with a defined, logged conflict rule. Never silently lose an edit.
5. Sync status is always visible to the user, and nothing pending is ever discarded.
6. Every sync change is tested with simulated offline devices editing the same data.

## 10. Security and permissions
1. **Permissions are enforced in the backend** (Electron main process / server), not only by hiding UI.
2. Least privilege by default: a cashier can sell, not void, discount beyond a limit, see costs or delete.
3. Sensitive actions (void, return above a limit, price override, delete, settings) are audited: who, when, what, before/after.
4. PINs and passwords are hashed (scrypt/bcrypt), with lockout after failed attempts; auto-lock when idle.
5. Validate every input at the boundary (Zod), even from our own UI.
6. No secrets in the repo; `.env` and keys stay out of git.
7. Customer and business data never goes to third parties (analytics, logs, AI) without the owner's consent; crash reports contain no customer data.
8. Renderer stays sandboxed: `contextIsolation` on, `nodeIntegration` off, only allow-listed external URLs.

## 11. Errors, logging and reliability
1. Never swallow an error. Show the user a human message; log the technical one.
2. An error boundary on every screen; one failure must not white-screen the app.
3. Automatic local backups (daily plus before every update), with restore tested.
4. Crash and error reporting with app version and device, never customer data.
5. Hardware failures (printer offline, scanner glitch) never block a sale; they queue or retry.

## 12. Testing and the definition of done
A change is **done** only when all of these are true:
1. The research note exists or was updated (for features).
2. The real flow was traced; all callers still work.
3. Every edge case is listed and has an automated test; bug fixes have a test proven to fail without the fix.
4. Typecheck clean in every affected package; the **full** test suite passes.
5. Money and stock functions have tests for: happy path, validation failure, wrong-business access, reversal/void, rounding.
6. UI changes were checked in the running app, in all states (loading, empty, error, success).
7. Every new string has a translation key; no hard-coded text.
8. Permissions are enforced in the backend for new sensitive actions.
9. Performance was considered for large data; no regressions against the budgets.
10. The user got a clear report: what changed, how it was verified, what was not verified, and any follow-ups.

## 13. Language and content
1. **English first**; all text through translation keys; other languages are completed later without code changes.
2. Plain, friendly, consistent words (a glossary of terms in `plans/`); no jargon in shopkeeper views.
3. Error messages say what happened and what to do next, never a stack trace.

## 14. Printing, export and hardware
1. Receipts print in solid black, sized for 58/80 mm thermal and A4, with all legally required fields.
2. Every list and report exports to PDF and Excel/CSV, matching the current filters; CSV includes a BOM and real numbers.
3. Prints and exports carry the business name, date range and generation time.
4. Hardware support (scanner, printer, cash drawer, scale) is tested on real devices before it's called supported.

## 15. Compliance and legal
1. FBR rules are followed exactly when FBR mode is on (invoice number, QR, 24-hour offline upload, closings, retention).
2. Records are kept for at least 6 years; nothing legally required is ever deleted.
3. Third-party licenses are respected and listed.

## 16. Environment and dependencies
1. Pinned Node LTS and pinned dependency versions; the lockfile is always committed.
2. Add a dependency only when it clearly beats writing a small amount of code; prefer well-maintained, permissively licensed packages.
3. Native modules must build on Windows and macOS in CI before merging.

## 17. Git and collaboration
1. **AI never commits or pushes unless the user explicitly asks at that moment.**
2. Small, focused changes; one concern per change; clear commit messages when asked to commit.
3. No unrelated refactors mixed into a feature change.

## 18. Communication
1. Be honest: report failures, skipped steps and uncertainty plainly.
2. Ask before big or hard-to-reverse decisions (data model changes, deleting data, new dependencies, architecture shifts); decide small things with sensible defaults and say so.
3. Recommend, don't just list options.

## 19. Token efficiency (AI)
1. Use the project skills instead of re-exploring (`research-feature`, `add-feature`, `db-change`, `run-tests`, `run-app`).
2. Read only what's needed (`grep -n`, line ranges); use an Explore subagent for broad searches.
3. Keep command output short (`tail`, `grep`); never dump whole logs or lockfiles.
4. Reuse research notes and plan sections; don't re-research what's already written down.
5. One task per session; summarize at the end so the next session starts clean.
