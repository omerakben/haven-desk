import { beforeEach, describe, expect, it, vi } from "vitest";

const assertOllamaReady = vi.fn();
const extractEnvelope = vi.fn();

vi.mock("@/lib/health", () => ({ assertOllamaReady: (...a: unknown[]) => assertOllamaReady(...a) }));
vi.mock("@/lib/optimizer/extract", () => ({
  extractEnvelope: (...a: unknown[]) => extractEnvelope(...a),
}));

import { POST } from "./route";

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/optimize/compile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

describe("POST /api/optimize/compile", () => {
  beforeEach(() => {
    assertOllamaReady.mockReset();
    extractEnvelope.mockReset();
    assertOllamaReady.mockResolvedValue(null);
    extractEnvelope.mockResolvedValue({
      goal: "Help support",
      request: "Draft a reply",
      context: "Customer has a receipt",
      expectedFormat: "Email",
      limitations: "Do not promise a refund",
    });
  });

  it("400s on missing prompt before checking engine health", async () => {
    const res = await post({ targetId: "gpt-5-5" });

    expect(res.status).toBe(400);
    expect(assertOllamaReady).not.toHaveBeenCalled();
  });

  it("400s on a null JSON body instead of throwing", async () => {
    const res = await post(null);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toMatch(/Missing 'prompt'/);
    expect(assertOllamaReady).not.toHaveBeenCalled();
  });

  it("400s on unknown target, preset, effort, and toggles", async () => {
    expect((await post({ prompt: "x", targetId: "missing" })).status).toBe(400);
    expect((await post({ prompt: "x", targetId: "gpt-5-5", presetId: "sales" })).status).toBe(400);
    expect((await post({ prompt: "x", targetId: "gpt-5-5", effortId: "turbo" })).status).toBe(400);
    expect((await post({ prompt: "x", targetId: "gpt-5-5", toggles: { unknown: true } })).status).toBe(400);
    expect((await post({ prompt: "x", targetId: "gpt-5-5", toggles: { cot: "yes" } })).status).toBe(400);
  });

  it("passes through the standard health-gate response", async () => {
    assertOllamaReady.mockResolvedValue(
      Response.json({ error: "Ollama isn't running.", reason: "ollama_down" }, { status: 503 })
    );

    const res = await post({ prompt: "rough", targetId: "gpt-5-5" });
    const data = await res.json();

    expect(res.status).toBe(503);
    expect(data.error).toMatch(/Ollama/);
    expect(extractEnvelope).not.toHaveBeenCalled();
  });

  it("returns a clean JSON error when envelope extraction fails", async () => {
    extractEnvelope.mockRejectedValue(new Error("model returned invalid JSON"));

    const res = await post({ prompt: "rough", targetId: "gpt-5-5" });
    const data = await res.json();

    expect(res.status).toBe(502);
    expect(data.error).toMatch(/Couldn't process/);
  });

  it("extracts, compiles, and returns one-shot JSON", async () => {
    const res = await post({
      prompt: "rough",
      targetId: "gpt-5-5",
      effortId: "medium",
      toggles: { cot: true },
      presetId: "coding",
    });
    const data = await res.json();

    expect(res.status).toBe(200);
    // The request's abort signal must reach the upstream Gemma call so a
    // client Stop/disconnect cancels the extraction instead of orphaning it.
    expect(extractEnvelope).toHaveBeenCalledWith("rough", { signal: expect.any(AbortSignal) });
    expect(data.compiled).toContain("## Instructions");
    expect(data.compiled).toContain("Preset: Coding");
    expect(data.target).toMatchObject({ id: "gpt-5-5", label: "GPT-5.5", effortLabel: "Medium" });
    expect(data.chars).toBe(data.compiled.length);
  });
});
