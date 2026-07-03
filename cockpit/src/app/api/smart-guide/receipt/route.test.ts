import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
const findMany = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: {
    handoffReceipt: {
      create: (...a: unknown[]) => create(...a),
      findMany: (...a: unknown[]) => findMany(...a),
    },
  },
}));

import { GET, POST } from "./route";

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/smart-guide/receipt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe("smart-guide receipt route", () => {
  beforeEach(() => {
    create.mockReset();
    findMany.mockReset();
    create.mockResolvedValue({ id: "r1" });
  });

  it("400s without a target", async () => {
    expect((await post({ wordCount: 10, factCount: 1 })).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it("creates a receipt with sanitized counts", async () => {
    await post({ target: "clipboard", wordCount: 42.9, factCount: -3 });
    expect(create).toHaveBeenCalledWith({
      data: { target: "clipboard", wordCount: 42, factCount: 0 },
    });
  });

  it("GET lists the 20 most recent, newest first", async () => {
    findMany.mockResolvedValue([{ id: "r1" }]);
    const res = await GET();
    expect(findMany).toHaveBeenCalledWith({ orderBy: { createdAt: "desc" }, take: 20 });
    expect((await res.json()).receipts).toEqual([{ id: "r1" }]);
  });
});
