# Business Suite — guide for Claude

Offline-first POS / inventory / khata app for Pakistani shops. **It is live with real shops:** the desktop app (Electron + React + SQLite) syncs with our online server (Fastify + MariaDB on Hostinger), which also serves the web app and our Admin panel. A regression hits real money, so change only what the task needs.

**Before any change, read `docs/ARCHITECTURE.md`**: where each area's code lives, how its data flows, and what else to check when you change it. Roadmap: `../plans/Business Suite production plan.md` (outside the repo). UI/UX audit with per-screen P0/P1/P2 fixes: `../plans/UI UX audit.md` (details in `../plans/ui-audit/`). UI quality is non-negotiable: every screen needs loading/empty/error states, visible save errors, keyboard flow, and design-system components (not one-off styles).

## Ground rules
Full rulebook: `docs/RULES.md` (end goal, research, architecture, data integrity, UI/UX, performance, offline/sync, security, testing & definition of done). Read the relevant sections before any feature work; the essentials:
- **Never commit or push** unless the user explicitly asks in that moment; each yes covers only that commit. Leave changes in the working tree. Work on a branch, never straight on `main`.
- **Merging to `main` is a release.** Hostinger builds and restarts the server about 60–85 s after a push to `main` (see the `release-check` skill). `.github/` is untracked and stays out of commits.
- **Keep the docs true.** A change that moves code, adds an area, or adds a new "if you change X, check Y" danger updates `docs/ARCHITECTURE.md` (and this file if a rule or command changes) in the same branch.
- **The user is not technical.** Reply in short, very simple words with one clear recommendation; sketches as text in the chat only.
- **Browsers:** never the Claude in Chrome extension or the user's own browsers. Only Playwright's headless test browser or the driven Electron window. Check the live site with `curl` only, and never load-test it.
- **Principal-engineer code quality (non-negotiable)** — full list in `../plans/Business Suite production plan.md` §8.0. Minimal code without losing readability; reuse existing components/hooks/utilities before creating new ones; never duplicate logic, UI or styles; single-responsibility components; no hacks, workarounds or tech debt; review your own diff for duplication, unused imports/files, redundant logic, bugs, accessibility and performance before saying done.
- **English first.** Write UI copy in English; other locales (`ur`, `ur-roman`, `ps`) are secondary — add the key to all four files, but non-English values may copy the English text until translated.
- Run typecheck + tests before saying something is done (see "Commands").
- **Desktop + web, always.** The product ships for desktop (SQLite) and web (server + MariaDB/MySQL). Build every feature so the same screens and core rules can run on both: screens only via `window.api`, nothing SQLite-only in core, note the MariaDB impact of schema changes.
- **UI must be incredibly professional** (enterprise grade, Shopify/Stripe/Linear level), including onboarding. Copy follows `docs/WRITING.md` (tone, button names, error messages, glossary). Shared pieces are shown in the dev-only component gallery (`#/dev/gallery`, in `pnpm dev` and the screenshot build). Any screen you touch must meet `../plans/UI UX audit.md` and plan §5 before you call it done.
- **Verify, never assume.** Before changing anything, trace the real existing flow in the code (schema → core → handler → preload → screen → tests) and confirm how it behaves today; check every caller of what you change (`grep` for usages). Base decisions on what the code actually does, not on guesses or on these docs if they disagree with the code.
- **Production-ready means:** every edge case listed and handled, automated tests for each (including a test proving the bug/case fails without the change), typecheck clean, full test suite passing, and the real flow checked in the running app when UI is involved. Report anything not verified as unverified.
- **Token-efficient:** use the project skills instead of re-exploring; read only the parts of files you need (`grep -n`, offsets); use an Explore subagent for broad searches; keep command output short (`tail`, `grep`).
- **Research first.** Before building or enhancing any feature or screen, use the `research-feature` skill: check `../plans/research/<module>.md`, research how industry leaders (Pakistan + international) handle it incl. every edge case and UI/UX, save/update the note, then build to that standard.

## Layout (pnpm monorepo, Turbo)
| Path | What |
|---|---|
| `packages/types` | `Paisa` money type, enums (`enums.ts`) |
| `packages/db` | Drizzle schema written once for **SQLite** (`src/schema/*.ts`, migrations in `migrations/`); the **MariaDB** schema (`src/schema-mysql/`) and its migrations (`migrations-mysql/`) are generated from it (`db:generate:mysql`). The `mysql` export condition (server, MariaDB tests) selects the MariaDB tables |
| `packages/core` | **All business logic.** Functions take `(db, ctx, input)`; inputs validated with Zod schemas in `src/validation/` |
| `packages/core/src/client.ts` | Renderer-safe exports (pure functions + Zod schemas). Renderer imports **values** only from `@business-suite/core/client`; types may come from `@business-suite/core` |
| `packages/ui` | Design system (Button, Input, Select, Modal, DataTable…), accent `#E74425` |
| `packages/api` | The one API contract: `channels.ts` (call names), `permissions.ts` (what each call needs), `client.ts` (`createApi(invoke)` → typed `window.api`). Desktop sends it over IPC, the web over HTTPS |
| `packages/api/src/service/` | **The one backend** (`createService(db, platform)`): every channel → core, permission check, refusal audit, writer context, `audit()`. Desktop IPC and the server's HTTP both call `service.call(channel, session, extra, args)`; only computer-specific calls (files, printers, backups, first-run setup) are `PlatformHandlers` per transport |
| `packages/app` | **All screens** (`screens/`), shared components, `locales/{en,ur,ur-roman,ps}/*.json`, React Query + Zustand session; `AppRoot` mounts it |
| `apps/desktop/electron/` | Main process: `handlers.ts` (IPC → shared service + desktop platform calls), `preload.ts` (`createApi` over IPC), `db.ts` (init + migrations), printing/devices |
| `apps/desktop/src/` | Only the renderer entry (mounts `AppRoot`) |
| `apps/web` | The browser app (`../plans/research/web-app.md`): mounts the same `AppRoot` with `host` = web; `window.api` over `createHttpTransport` (`packages/api/src/http.ts`, the HTTP contract shared with the server); `browser-platform.ts` answers the computer-only calls (file chooser, print dialog). Dev server proxies `/api`, `/auth`, `/scanner`, `/health` to `BS_SERVER_URL` (default `http://localhost:3000`) |
| `apps/admin` | Our own team's panel (`../plans/Admin panel plan.md`), English only, served by the same server at `/admin/`: shops, payments, computers, PIN help, activity, team, settings. Calls `/admin-api/<call>` with its own cookie sign-in (password + phone code); the contract is `@business-suite/api/admin` (`packages/api/src/admin.ts`), the server side `apps/server/src/admin/`. Never shows a shop's sales, stock, khata or customers |
| `packages/sync` | Sync engine (`../plans/research/sync-engine.md`): `protocol.ts` (push/pull/snapshot shapes), `client.ts` (till: `syncNow`, `bootstrap`, on SQLite), `server.ts` (push checks + per-field conflicts, pull, snapshot, restore detection, on MariaDB), `same-work.ts` (the same job done offline on two devices is counted once), `history.ts` (counts old change log no till needs; deletes nothing). The server's change log is written by triggers (`packages/db/src/sync-triggers-mysql.ts`) |
| `apps/server` | Fastify + MariaDB (`../plans/research/server-auth.md`): `auth.ts` (owner sign-up/sign-in, pairing codes, device tokens, PIN sessions), `app.ts` (`buildServer`: `/auth/*`, `POST /api/<channel>` → shared service), `main.ts` (env: `DATABASE_URL`, `PORT`, `HOST`, `TRUST_PROXY`, `TZ`). A shop's standing with us (trial, paid, late, stopped) is worked out from its dates in `shops/standing.ts`; `assertOpen` refuses a stopped shop with `shop_stopped` (never `device_signed_out`), and a desktop till keeps selling. The Admin panel and trials are off until `ADMIN_SECRET_KEY` is set (all env: `main.ts`). Server-only tables: `packages/db/src/schema-server/` |

Screens talk to the backend **only** through `window.api` (typed from `packages/api`). Never import Electron/Node in `packages/app` — the same screens run on the web. Where desktop and web differ (printers, backups, sign-in), ask `useHost()` (`packages/app/src/lib/host.tsx`).

## Data rules (do not break)
- **Money is integer paisa** (`toPaisa`/`toRupees`/`formatMoney` in `@business-suite/types`). Inputs from forms are rupees; convert in core.
- **IDs are client-generated UUIDs** (`id()` helper). Never auto-increment.
- **Append-only ledgers:** `stock_ledger`, `ledger_events` (khata: + = they owe us), `account_ledger` (cash/bank). Never UPDATE/DELETE rows there. Balances are always `SUM(...)`. Corrections = reversal rows (`refType: "reversal"`, `refId` → original row); see `invoice/void-sale.ts`, `ledger/record-party-payment.ts`.
- Every ledger row carries `refType` + `refId` back to its source document.
- **Core is async and database-neutral** (runs on SQLite now, MariaDB on the server): always `await` queries; multi-row writes go in **one `withTransaction(db, async (tx) => …)`** (`packages/core/src/lib/db.ts`; nested calls become savepoints, concurrent ones queue); inside it await only database calls. Insert/update-and-read-back with `insertRow` / `updateRow`, never `.returning()`. No `.get()/.all()/.run()` in core — a test enforces it (only `lib/db.ts` and `search/full-text.ts` may use SQLite-only calls).
- Every query is scoped by `businessId`.
- **Sync-ready** (`../plans/research/sync-ready-data.md`):
  - Every table is classified in `packages/db/src/sync-tables.ts` as editable, append or local.
  - Editable tables carry `...editStamps()`.
  - Synced rows are never deleted, and append-only rows are never updated. Triggers enforce both, on SQLite and MariaDB.
  - SQLite triggers write the outbox (`sync_queue`: the write's data plus `seen_seq`). MariaDB triggers write the server's change log (`sync_changes`), numbered per business under a counter lock; the server's connections run READ COMMITTED so writers queue instead of failing.
  - A new synced table must be FK-ordered in `SYNC_TABLES` (parents first) and have `business_id` or an entry in `SYNC_OWNERS`; tests check both.
  - Who and which till wrote something comes from the writer context: `runAsWriter`, set in `service.call()`. Core reads it with `currentDeviceCode()`; never hard-code a device code.
- Voided sales (`sales.voidedAt`) must be excluded from totals/reports.
- **Stock totals are kept ready**, never summed from history on screens: every new `stock_ledger` row also adds to `stock_totals` (a local table, filled by the same triggers on SQLite and MariaDB, checked and rebuilt from `packages/db/src/stock-totals.ts` at till startup and daily on the server). Write stock only through `recordStockMovement`/`recordStockChange`, never by hand.
- **Offline devices can do the same job twice** (void one bill, clear one cheque, edit one payment, receive one transfer). The server settles it at the next pull (`packages/sync/src/same-work.ts`). A new action that two tills can both do offline goes through the `sync-change` skill.
- **"Now" is `now()` from `@business-suite/types`, not `Date.now()`,** for anything people see as a date: bill dates, "today", report ranges, void and undo dates, future-date checks. It follows the server's clock once the server has answered (a shop computer's clock can be wrong). Technical stamps (`created_at` defaults, `updated_at`, a push's `deviceTime`, PIN lockouts, drafts, backups) stay on `Date.now()`: the server already corrects sync edit times by `deviceTime`. See `packages/types/src/clock.ts`.
- **Audit sensitive actions.** New sensitive handlers (voids, corrections, stock/price changes, settings, staff, money moved by hand) call `audit({...})` in `packages/api/src/service/index.ts` after success, with the values involved. `audit_log` is append-only. Refused attempts are logged automatically by `service.call()`.
- **Backups are automatic** (`apps/desktop/electron/backups.ts`, logic in `packages/db/src/backup.ts`): pre-update before new migrations, daily while running; kept in `<userData>/backups/`.
- **Permissions are enforced in the backend** (desktop main process / server, both via the shared service). Every API channel has an entry in `packages/api/src/permissions.ts` ("public" / "authenticated" / a permission from `packages/core/src/users/permissions.ts`); a new channel without one won't compile. The main process trusts only its own session (set by a real PIN check). Screens hide actions with `useCan(permission)` from `packages/app/src/lib/use-can.ts` — same map. Cashiers never receive purchase prices (`withoutCosts`).

## Commands
```bash
pnpm --filter @business-suite/desktop dev          # run the app
pnpm build:online                                  # what Hostinger builds: web + admin + bundled server → apps/server/dist/main.js
pnpm --filter @business-suite/<pkg> typecheck      # types | db | core | ui | api | app | desktop | server
pnpm --filter @business-suite/db db:generate       # new SQLite migration after a schema change
pnpm --filter @business-suite/db db:generate:mysql # …and regenerate the MariaDB schema + migration (always both)
pnpm test:core:mariadb                             # the core suite against MariaDB (local server)
pnpm test:server                                   # apps/server HTTP tests against MariaDB (bs_srv_* databases)
pnpm test:sync:electron                            # two SQLite tills + the real server process on MariaDB (end to end)
pnpm test:screens                                  # screenshot tests: built app in Electron vs approved images (apps/desktop/e2e)
pnpm test:screens:update                           # after an intended look change: new approved images (review them)
pnpm --filter @business-suite/server dev           # run the server (needs DATABASE_URL=mysql://…)
pnpm --filter @business-suite/web dev              # run the web app (http://localhost:5180; test it only in a Playwright browser)
pnpm --filter @business-suite/admin dev            # our Admin panel (http://localhost:5182/admin/; server needs ADMIN_SECRET_KEY, ADMIN_SETUP_CODE)
```
**Tests:** locally better-sqlite3 is built for Electron, so run `pnpm test:core:electron [file]` (Vitest under Electron's Node). CI runs `pnpm --filter @business-suite/core test` under plain Node 22.
DB tests use `createTestDb()` (in-memory SQLite with real migrations). Integration tests are `*.integration.test.ts` next to the code.

## Environment
- **Node 22 LTS** (`.nvmrc`; installed via nvm at `~/.nvm/versions/node/v22.23.5`). Homebrew Node 26 is also on this Mac and can't build better-sqlite3 11 — if `node -v` isn't 22, prefix commands with `export PATH="$HOME/.nvm/versions/node/v22.23.5/bin:$PATH" &&`.
- `pnpm --filter @business-suite/desktop rebuild:electron-sqlite` builds SQLite for Electron on the host platform (needed before running the app).
- The network is slow; never pass `--config.fetch-timeout` to pnpm (breaks pnpm 11).

## Skills
Use the project skills in `.claude/skills/` instead of re-exploring: `research-feature` (always first for features), `add-feature`, `db-change`, `sync-change` (anything a till sends or receives, or two devices can both do), `run-tests`, `run-app`, `release-check` (before asking to merge, and after the push).
