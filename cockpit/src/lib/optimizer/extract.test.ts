import { describe, expect, it } from "vitest";

import { normalizeEnvelope, PROMPT_ENVELOPE_SCHEMA } from "@/lib/optimizer/extract";

describe("normalizeEnvelope", () => {
  it("trims fields and falls request back to the raw prompt only", () => {
    const envelope = normalizeEnvelope(
      {
        goal: "  Improve customer support  ",
        request: "   ",
        context: " Existing ticket data ",
        expectedFormat: " ",
        limitations: " Do not invent policy ",
      },
      "  Help me answer this refund email.  "
    );

    expect(envelope).toEqual({
      goal: "Improve customer support",
      request: "Help me answer this refund email.",
      context: "Existing ticket data",
      expectedFormat: "",
      limitations: "Do not invent policy",
    });
  });

  it("treats non-string extracted values as empty", () => {
    const envelope = normalizeEnvelope(
      { goal: 5, request: null, context: ["x"], expectedFormat: {}, limitations: false },
      "Raw task"
    );

    expect(envelope).toEqual({
      goal: "",
      request: "Raw task",
      context: "",
      expectedFormat: "",
      limitations: "",
    });
  });

  it("caps long fields deterministically", () => {
    const envelope = normalizeEnvelope(
      {
        goal: "g".repeat(3_000),
        request: "r".repeat(5_000),
        context: "c".repeat(9_000),
        expectedFormat: "f".repeat(3_000),
        limitations: "l".repeat(3_000),
      },
      "raw"
    );

    expect(envelope.goal).toHaveLength(2_000);
    expect(envelope.request).toHaveLength(4_000);
    expect(envelope.context).toHaveLength(8_000);
    expect(envelope.expectedFormat).toHaveLength(2_000);
    expect(envelope.limitations).toHaveLength(2_000);
  });

  it("does not truncate a long raw prompt when falling back to it as the request", () => {
    const raw = "x".repeat(30_000);
    const envelope = normalizeEnvelope({ request: "" }, raw);

    // The fallback is the user's own text — it must survive far beyond the
    // 4k model-field cap (the route accepts prompts up to 80k).
    expect(envelope.request).toHaveLength(30_000);
  });

  it("keeps the schema locked to the envelope keys", () => {
    expect(PROMPT_ENVELOPE_SCHEMA.additionalProperties).toBe(false);
    expect(PROMPT_ENVELOPE_SCHEMA.required).toEqual([
      "goal",
      "request",
      "context",
      "expectedFormat",
      "limitations",
    ]);
  });
});
