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

```
pnpm install
```

`pnpm install` will ask you to approve build scripts the first time (better-sqlite3, electron, esbuild all need to run installers/download binaries). These are already pre-approved in `pnpm-workspace.yaml`.

## Commands

| Command | What it does |
|---|---|
| `pnpm --filter @business-suite/core test` | Runs packages/core's Vitest suite (pure logic + real in-memory-SQLite integration tests) |
| `pnpm --filter <pkg> typecheck` | Typechecks one package (`@business-suite/types`, `@business-suite/db`, `@business-suite/core`, `@business-suite/ui`, `@business-suite/desktop`) |
| `pnpm --filter @business-suite/db db:generate` | Regenerates SQL migrations from the Drizzle schema after a schema change |
| `pnpm --filter @business-suite/desktop dev` | Boots the Electron app in dev mode |

## Running the desktop app

better-sqlite3 is a native module. `pnpm install` compiles/fetches it for the **Node.js version running pnpm** — but Electron bundles its own Node with a different ABI, so the app will crash on launch with a `NODE_MODULE_VERSION mismatch` error until it's rebuilt for Electron specifically:

```
pnpm --filter @business-suite/desktop rebuild:electron-sqlite
pnpm --filter @business-suite/desktop dev
```

**Important:** because pnpm hard-links one physical copy of better-sqlite3's compiled binary across every package that depends on it, running `rebuild:electron-sqlite` also breaks `packages/core`'s test suite (which runs under plain Node) until you restore the Node build. `pnpm install --force` and `pnpm rebuild better-sqlite3` both report success without actually refetching the binary — the reliable way is running better-sqlite3's own installer directly from inside its package directory (the `--cwd` flag doesn't work here — you have to actually `cd`):

```
cd node_modules/.pnpm/better-sqlite3@*/node_modules/better-sqlite3
node ../../../.pnpm/prebuild-install@*/node_modules/prebuild-install/bin.js
cd -
```

(Or just resolve the two paths with `Get-ChildItem`/`ls` if the glob doesn't expand the way you expect — there's only ever one installed version of each, so tab-completion works fine.)

This isn't a bug to "fix" so much as an inherent tradeoff of one binary being shared between a plain-Node consumer (tests) and an Electron consumer (the app) in the same workspace — worth a proper look (e.g. forcing a distinct resolution for apps/desktop's copy) once the project has more than one native dependency to juggle.

## Architecture rules (see the full project brief for details)

- **Business logic lives only in `packages/core`.** Never duplicate tax/stock/ledger math in an app.
- **Stock, party balances, and cash/bank balances are never stored as mutable running totals.** They're always `SUM()`'d from an append-only event table (`stock_ledger`, `ledger_events`, `account_ledger`). This is what makes offline sync safe later — replaying events from two devices that were both offline never causes one to silently overwrite the other.
- **One accent color for every primary action, everywhere** — see `packages/ui/tailwind.config.ts`.
- **RTL-ready from day one** — components use logical Tailwind utilities (`ms-`/`me-`/`ps-`/`pe-`/`text-start`/`text-end`), not `ml-`/`mr-`/`text-left`, so Urdu/Pashto don't require retrofitting later.
- IDs are client-generated UUIDs, not auto-increment integers — required for safe multi-device offline sync (two offline devices must never generate colliding primary keys).
