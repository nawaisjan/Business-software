import { defineConfig } from "@playwright/test";

/**
 * Screenshot tests (plan §5.12): the built app in Electron, compared with approved images.
 * Run `pnpm test:screens`; after an intended change, `pnpm test:screens:update` and review the
 * new images. Baselines are per platform (fonts render differently); CI checks macOS.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  workers: 1,
  reporter: [["list"]],
  snapshotPathTemplate: "{testDir}/__screenshots__/{platform}/{arg}{ext}",
  expect: {
    toHaveScreenshot: {
      // CSS pixels: the same baseline on Retina and normal screens.
      scale: "css",
      animations: "disabled",
      caret: "hide",
      // Tight: a 4 px spacing change on a card must fail. Raise only for real rendering noise.
      maxDiffPixelRatio: 0.001,
    },
  },
});
