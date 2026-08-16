/**
 * The renderer-safe subset of this package — pure functions and Zod schemas only,
 * nothing that touches a database or a Node-only module (crypto, fs, etc.).
 *
 * Every other function in packages/core takes a DbClient and only ever runs in the
 * Electron main process, reached via IPC — the renderer should never import them
 * directly. It matters which entry point a renderer file uses: importing anything
 * at all from the main "@business-suite/core" barrel pulls its *entire* module graph
 * into Vite's dependency scan, including things like users/pin-hash.ts's `node:crypto`
 * import, which can't run in a `nodeIntegration: false` renderer. Import types from
 * the main barrel all you like (type-only imports are erased before bundling either
 * way) — but import values (functions, schemas) from here.
 */
export * from "./invoice/calculate-totals";
export * from "./validation/party.schema";
export * from "./validation/item.schema";
export * from "./validation/sale.schema";
export * from "./validation/purchase.schema";
export * from "./validation/account.schema";
export * from "./validation/onboarding.schema";
export * from "./validation/settings.schema";
export * from "./validation/user.schema";
export * from "./validation/bulk-import.schema";
export * from "./validation/warehouse.schema";
export * from "./validation/inventory.schema";
export * from "./validation/category.schema";
export * from "./validation/unit.schema";
