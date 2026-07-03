import { beforeEach, describe, expect, it, vi } from "vitest";

const settingsFindUnique = vi.fn();
const factFindMany = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: {
    settings: { findUnique: (...a: unknown[]) => settingsFindUnique(...a) },
    memoryFact: { findMany: (...a: unknown[]) => factFindMany(...a) },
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
});
