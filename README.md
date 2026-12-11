# Business Suite

Billing, inventory, and accounting suite for small/medium businesses — desktop (Electron) and web (Next.js, not yet scaffolded) sharing one codebase. See the project brief for the full product spec.

## Structure

```
apps/
  desktop/        Electron + Vite + React (SQLite via better-sqlite3 + Drizzle)
packages/
  core/           Business logic — invoice totals, stock/party/account ledgers, validation
  db/             Drizzle schema (SQLite now, Postgres-compatible column types for later)
  ui/             Design system — one accent color, RTL-ready components
  types/          Shared enums and the paisa-based money type
```

## Setup

Requires **Node 22 LTS** (pinned in `.nvmrc`; newer Node versions can't build better-sqlite3 11). With nvm:

```
nvm use          # picks up .nvmrc
pnpm install
```

## Commands

| Command | What it does |
|---|---|
| `pnpm --filter @business-suite/desktop dev` | Runs the desktop app in dev mode |
| `pnpm typecheck` | Typechecks every package (same as CI) |
| `pnpm --filter @business-suite/core test` | Core tests under plain Node (what CI runs) |
| `pnpm test:core:electron [file]` | Core tests under Electron's Node — use this locally once SQLite is built for Electron |
| `pnpm --filter @business-suite/db db:generate` | New SQL migration after a schema change |
| `pnpm --filter @business-suite/desktop rebuild:electron-sqlite` | Builds better-sqlite3 for Electron on this machine (needed once before running the app) |

## Running the desktop app

better-sqlite3 is a native module. `pnpm install` builds it for **Node**, but Electron needs its own build, so before the first run:

```
pnpm --filter @business-suite/desktop rebuild:electron-sqlite
pnpm --filter @business-suite/desktop dev
```

The rebuild detects the current platform and architecture (macOS, Windows, Linux; arm64/x64). Override with `ELECTRON_TARGET_PLATFORM` / `ELECTRON_TARGET_ARCH` if needed. Installers built with electron-builder rebuild native modules for their own target automatically.

pnpm shares one physical copy of the better-sqlite3 binary across packages, so after the Electron rebuild a plain-Node test run fails with `NODE_MODULE_VERSION`. Locally, run tests with `pnpm test:core:electron` (same binary as the app) instead of swapping builds back and forth. CI (`.github/workflows/ci.yml`) runs typecheck and tests on Windows and macOS under plain Node 22.

## Architecture rules (see the full project brief for details)

- **Business logic lives only in `packages/core`.** Never duplicate tax/stock/ledger math in an app.
- **Stock, party balances, and cash/bank balances are never stored as mutable running totals.** They're always `SUM()`'d from an append-only event table (`stock_ledger`, `ledger_events`, `account_ledger`). This is what makes offline sync safe later — replaying events from two devices that were both offline never causes one to silently overwrite the other.
- **One accent color for every primary action, everywhere** — see `packages/ui/tailwind.config.ts`.
- **RTL-ready from day one** — components use logical Tailwind utilities (`ms-`/`me-`/`ps-`/`pe-`/`text-start`/`text-end`), not `ml-`/`mr-`/`text-left`, so Urdu/Pashto don't require retrofitting later.
- IDs are client-generated UUIDs, not auto-increment integers — required for safe multi-device offline sync (two offline devices must never generate colliding primary keys).
