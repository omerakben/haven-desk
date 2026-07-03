import { beforeEach, describe, expect, it, vi } from "vitest";

const findMany = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: {
    handoffReceipt: {
      findMany: (...a: unknown[]) => findMany(...a),
    },
  },
}));

import { GET } from "./route";

describe("smart-guide receipt route", () => {
  beforeEach(() => {
    findMany.mockReset();
  });

  it("GET lists the 20 most recent, newest first", async () => {
    findMany.mockResolvedValue([{ id: "r1" }]);
    const res = await GET();
    expect(findMany).toHaveBeenCalledWith({ orderBy: { createdAt: "desc" }, take: 20 });
    expect((await res.json()).receipts).toEqual([{ id: "r1" }]);
  });
});
