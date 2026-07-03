import { beforeEach, describe, expect, it, vi } from "vitest";

// Regression net for applyMerge's provenance contract: accepting a merge
// proposal authored off a frontier hand-off answer must carry that provenance
// onto the surviving target (never launder cloud-authored wording as purely
// local), and a non-frontier proposal must never reset an already-true target
// back to false (OR-only semantics).

const update = vi.fn();
const del = vi.fn();
const tx = vi.fn(async (ops: unknown[]) => ops);

vi.mock("@/lib/db", () => ({
  prisma: {
    memoryFact: {
      update: (...args: unknown[]) => update(...args),
      delete: (...args: unknown[]) => del(...args),
    },
    $transaction: (ops: unknown[]) => tx(ops),
  },
}));

const embedDocuments = vi.fn();
vi.mock("@/lib/embeddings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./embeddings")>();
  return { ...actual, embedDocuments: (...args: unknown[]) => embedDocuments(...args) };
});

// memoryLoop pulls in ollama/config for the model steps applyMerge never uses.
vi.mock("@/lib/ollama", () => ({ chat: vi.fn(), chatJson: vi.fn() }));
vi.mock("@/lib/config", () => ({ getEffectiveConfig: vi.fn() }));

import { applyMerge } from "./memoryLoop";

describe("applyMerge provenance contract", () => {
  beforeEach(() => {
    update.mockClear();
    del.mockClear();
    tx.mockClear();
    embedDocuments.mockResolvedValue([[0.1, 0.2]]);
  });

  it("a frontier-derived proposal marks the target frontierDerived:true", async () => {
    await applyMerge("prop1", "target1", "merged wording", true);
    expect(update).toHaveBeenCalledWith({
      where: { id: "target1" },
      data: { value: "merged wording", embedding: JSON.stringify([0.1, 0.2]), frontierDerived: true },
    });
  });

  it("a non-frontier proposal never sets frontierDerived at all", async () => {
    await applyMerge("prop2", "target2", "merged wording", false);
    const call = update.mock.calls[0][0];
    expect(call.data).toEqual({ value: "merged wording", embedding: JSON.stringify([0.1, 0.2]) });
    expect("frontierDerived" in call.data).toBe(false);
  });

  it("an omitted flag also never sets frontierDerived (defaults to non-frontier)", async () => {
    await applyMerge("prop3", "target3", "merged wording");
    const call = update.mock.calls[0][0];
    expect("frontierDerived" in call.data).toBe(false);
  });
});
