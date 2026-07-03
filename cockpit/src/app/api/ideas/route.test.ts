import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
vi.mock("@/lib/db", () => ({ prisma: { idea: { create: (...a: unknown[]) => create(...a) } } }));
vi.mock("@/lib/project", () => ({ getActiveProjectId: vi.fn(async () => null) }));
vi.mock("@/lib/uploads", () => ({ saveDataUrlImage: vi.fn(async () => null) }));

import { POST } from "./route";

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/ideas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe("POST /api/ideas provenance", () => {
  beforeEach(() => {
    create.mockReset();
    create.mockResolvedValue({ id: "i1" });
  });

  it("persists frontierDerived when the client sends it", async () => {
    await post({ content: "A frontier answer", frontierDerived: true });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ frontierDerived: true }) }),
    );
  });

  it("defaults frontierDerived to false", async () => {
    await post({ content: "An ordinary note" });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ frontierDerived: false }) }),
    );
  });
});
