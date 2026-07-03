import { readFileSync } from "fs";
import { join } from "path";

import { describe, expect, it } from "vitest";

// Invariant: the never-share vault is a SHARE-surface control only. Local tool
// injection (rankFacts / getMemoryContext) must keep injecting locked facts, so
// memory.ts must never filter or select on neverShare — the vault lives in the
// Smart Guide bundle endpoint, not here.
describe("local memory injection ignores the vault flag", () => {
  it("memory.ts never references neverShare", () => {
    const src = readFileSync(join(__dirname, "memory.ts"), "utf8");
    expect(src).not.toMatch(/neverShare/);
  });
});
