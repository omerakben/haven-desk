import { beforeEach, describe, expect, it, vi } from "vitest";

const findMany = vi.fn();
const create = vi.fn();
vi.mock("@/lib/db", () => ({
  prisma: {
    memoryFact: {
      findMany: (...a: unknown[]) => findMany(...a),
      create: (...a: unknown[]) => create(...a),
    },
  },
}));

const chatJson = vi.fn();
vi.mock("@/lib/ollama", () => ({ chat: vi.fn(), chatJson: (...a: unknown[]) => chatJson(...a) }));
vi.mock("@/lib/config", () => ({ getEffectiveConfig: vi.fn(async () => ({ model: "m", baseUrl: "b" })) }));
vi.mock("@/lib/embeddings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./embeddings")>();
  return { ...actual, embedDocuments: vi.fn(async () => { throw new Error("no embed"); }) };
});

import { learnFromText } from "./memoryLoop";

describe("learnFromText frontier provenance", () => {
  beforeEach(() => {
    findMany.mockReset();
    create.mockReset();
    chatJson.mockReset();
    findMany.mockResolvedValue([]);
    create.mockResolvedValue({});
    chatJson.mockResolvedValue({ facts: [{ value: "Uses a warm tone", category: "preference" }] });
  });

  it("stamps new pending facts frontierDerived:true when set", async () => {
    await learnFromText({ text: "The reply used a warm tone.", projectId: null, frontierDerived: true });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ frontierDerived: true, status: "pending", source: "ai" }),
      }),
    );
  });

  it("defaults frontierDerived to false", async () => {
    await learnFromText({ text: "note", projectId: null });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ frontierDerived: false }) }),
    );
  });
});
