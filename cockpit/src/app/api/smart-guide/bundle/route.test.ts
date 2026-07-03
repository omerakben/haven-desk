import { beforeEach, describe, expect, it, vi } from "vitest";

const settingsFindUnique = vi.fn();
const factFindMany = vi.fn();
const receiptCreate = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: {
    settings: { findUnique: (...a: unknown[]) => settingsFindUnique(...a) },
    memoryFact: { findMany: (...a: unknown[]) => factFindMany(...a) },
    handoffReceipt: { create: (...a: unknown[]) => receiptCreate(...a) },
  },
}));

import { POST } from "./route";

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/smart-guide/bundle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe("POST /api/smart-guide/bundle", () => {
  beforeEach(() => {
    settingsFindUnique.mockReset();
    factFindMany.mockReset();
    receiptCreate.mockReset();
  });

  it("403s when Smart Guide is off", async () => {
    settingsFindUnique.mockResolvedValue({ smartGuideEnabled: false });
    expect((await post({ task: "help", factIds: [] })).status).toBe(403);
  });

  it("400s on an empty task", async () => {
    settingsFindUnique.mockResolvedValue({ smartGuideEnabled: true });
    expect((await post({ task: "  ", factIds: [] })).status).toBe(400);
  });

  it("403s when the settings row is missing", async () => {
    settingsFindUnique.mockResolvedValue(null);
    expect((await post({ task: "help", factIds: [] })).status).toBe(403);
    expect(factFindMany).not.toHaveBeenCalled();
  });

  it("403s when the settings read fails", async () => {
    settingsFindUnique.mockRejectedValue(new Error("db down"));
    expect((await post({ task: "help", factIds: [] })).status).toBe(403);
    expect(factFindMany).not.toHaveBeenCalled();
  });

  it("413s when the task exceeds the cap", async () => {
    settingsFindUnique.mockResolvedValue({ smartGuideEnabled: true });
    expect((await post({ task: "x".repeat(80_001), factIds: [] })).status).toBe(413);
    expect(factFindMany).not.toHaveBeenCalled();
  });

  it("filters non-string factIds before the query", async () => {
    settingsFindUnique.mockResolvedValue({ smartGuideEnabled: true });
    factFindMany.mockResolvedValue([]);

    await post({ task: "help", factIds: ["ok", 5, null, {}] });

    expect(factFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ["ok"] } }),
      }),
    );
  });

  it("strips locked facts in the DB query and composes the bundle", async () => {
    settingsFindUnique.mockResolvedValue({ smartGuideEnabled: true });
    factFindMany.mockResolvedValue([{ key: "Tone", value: "Warm and plain" }]);

    const res = await post({ task: "Rewrite this. Mail me at a@b.com", factIds: ["f1", "f2"] });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(factFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: ["f1", "f2"] },
          neverShare: false,
          deletedAt: null,
          status: "active",
        }),
      }),
    );
    expect(data.includedFactCount).toBe(1);
    expect(data.bundle).toContain("Warm and plain");
    expect(data.bundle).toContain("Rewrite this");
    expect(data.sensitiveSpans.some((s: { kind: string }) => s.kind === "email")).toBe(true);
  });

  it("no handoff key → preview only, never writes a receipt", async () => {
    settingsFindUnique.mockResolvedValue({ smartGuideEnabled: true });
    factFindMany.mockResolvedValue([]);

    const res = await post({ task: "help", factIds: [] });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.receipt).toBeUndefined();
    expect(receiptCreate).not.toHaveBeenCalled();
  });

  it("handoff with a valid target creates a server-computed receipt", async () => {
    settingsFindUnique.mockResolvedValue({ smartGuideEnabled: true });
    factFindMany.mockResolvedValue([{ key: "Tone", value: "Warm and plain" }]);
    receiptCreate.mockResolvedValue({
      id: "r1",
      createdAt: new Date().toISOString(),
      target: "clipboard",
      wordCount: 5,
      factCount: 1,
    });

    const res = await post({ task: "Rewrite this note", factIds: ["f1"], handoff: { target: "clipboard" } });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(receiptCreate).toHaveBeenCalledTimes(1);
    const callData = receiptCreate.mock.calls[0][0].data;
    expect(callData.target).toBe("clipboard");
    expect(Number.isInteger(callData.wordCount)).toBe(true);
    expect(callData.wordCount).toBeGreaterThan(0);
    expect(callData.factCount).toBe(1);
    expect(data.receipt).toEqual({
      id: "r1",
      createdAt: expect.any(String),
      target: "clipboard",
      wordCount: 5,
      factCount: 1,
    });
  });

  it("handoff with a blank target → 400, no receipt create", async () => {
    settingsFindUnique.mockResolvedValue({ smartGuideEnabled: true });
    factFindMany.mockResolvedValue([]);

    const res = await post({ task: "help", factIds: [], handoff: { target: "   " } });

    expect(res.status).toBe(400);
    expect(receiptCreate).not.toHaveBeenCalled();
  });

  it("handoff with an arbitrary target → 400, no receipt create (allowlist)", async () => {
    settingsFindUnique.mockResolvedValue({ smartGuideEnabled: true });
    factFindMany.mockResolvedValue([]);

    const res = await post({ task: "help", factIds: [], handoff: { target: "chatgpt-999-words" } });

    expect(res.status).toBe(400);
    expect(receiptCreate).not.toHaveBeenCalled();
  });

  it("handoff with a missing target → 400, no receipt create", async () => {
    settingsFindUnique.mockResolvedValue({ smartGuideEnabled: true });
    factFindMany.mockResolvedValue([]);

    const res = await post({ task: "help", factIds: [], handoff: {} });

    expect(res.status).toBe(400);
    expect(receiptCreate).not.toHaveBeenCalled();
  });

  it("a receipt-write rejection fails the whole call (never a silent loss)", async () => {
    settingsFindUnique.mockResolvedValue({ smartGuideEnabled: true });
    factFindMany.mockResolvedValue([]);
    receiptCreate.mockRejectedValue(new Error("db down"));

    // No `.catch` wraps the receipt write, so the rejection propagates out of
    // the route handler — the same uncaught shape the old receipt POST used,
    // which Next.js's request runtime turns into a 500 to the browser.
    await expect(post({ task: "help", factIds: [], handoff: { target: "download" } })).rejects.toThrow("db down");
  });
});
