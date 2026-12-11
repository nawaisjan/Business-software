import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";

/**
 * `client.ts` is what the screens (browser/renderer) import. Nothing it reaches may import
 * database code as a value — the schema pulls in Node-only modules (the writer context) and
 * would crash the renderer at startup. Types are fine (they vanish at build time).
 */
function reachable(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  const code = readFileSync(file, "utf8");
  for (const [, spec] of code.matchAll(/^(?:import|export)(?! type)[^;]*?from "(\.[^"]+)"/gm)) {
    const base = join(dirname(file), spec!);
    const target = [`${base}.ts`, join(base, "index.ts")].find(existsSync);
    if (target) reachable(target, seen);
  }
  return seen;
}

describe("the renderer entry (core/client)", () => {
  it("imports no database code as a value", () => {
    const root = __dirname;
    const offenders = [...reachable(join(root, "client.ts"))]
      .filter((file) => /^import(?! type)[^;]*from "@business-suite\/db/m.test(readFileSync(file, "utf8")))
      .map((file) => relative(root, file));
    expect(offenders).toEqual([]);
  });
});
