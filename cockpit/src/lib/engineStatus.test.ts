import { describe, expect, it } from "vitest";

import {
  ENGINE_DOWN_FIX,
  WARMING_THRESHOLD_MS,
  describeEngine,
  modelMissingFix,
  residentForRun,
  tierBlurb,
  tierForModel,
  type EngineStatusInput,
} from "./engineStatus";

const base: EngineStatusInput = {
  health: "ok",
  tier: "fast",
  activity: "idle",
  elapsedMs: 0,
};

describe("tierForModel", () => {
  it("maps the light presets to fast", () => {
    expect(tierForModel("gemma4:e2b")).toBe("fast");
    expect(tierForModel("gemma4:e4b")).toBe("fast");
  });

  it("maps the quality presets to thorough", () => {
    expect(tierForModel("gemma4:12b-mlx")).toBe("thorough");
    expect(tierForModel("gemma4:12b")).toBe("thorough");
  });

  it("returns null for unknown, custom, embedding, and empty tags", () => {
    expect(tierForModel("hermes4:70b")).toBeNull();
    expect(tierForModel("embeddinggemma")).toBeNull();
    expect(tierForModel("")).toBeNull();
    expect(tierForModel(undefined)).toBeNull();
    expect(tierForModel(null)).toBeNull();
  });
});

describe("describeEngine", () => {
  it("shows Checking… before the first health result", () => {
    const s = describeEngine({ ...base, health: "unknown" });
    expect(s.state).toBe("checking");
    expect(s.label).toBe("Checking…");
  });

  it("shows tier · Ready when healthy and idle", () => {
    expect(describeEngine(base)).toEqual({ state: "ready", label: "Fast · Ready" });
    expect(describeEngine({ ...base, tier: "thorough" })).toEqual({
      state: "ready",
      label: "Thorough · Ready",
    });
  });

  it("drops the tier prefix for an unknown/custom model", () => {
    expect(describeEngine({ ...base, tier: null })).toEqual({ state: "ready", label: "Ready" });
  });

  it("shows Not running when the engine is down and idle", () => {
    const s = describeEngine({ ...base, health: "ollama_down" });
    expect(s.state).toBe("offline");
    expect(s.label).toBe("Not running");
  });

  it("shows Needs setup when the model is not pulled", () => {
    const s = describeEngine({ ...base, health: "model_missing" });
    expect(s.state).toBe("needs-setup");
    expect(s.label).toBe("Needs setup");
  });

  it("shows Thinking… while waiting for the first token under the warm threshold", () => {
    const s = describeEngine({ ...base, activity: "waiting", elapsedMs: 800 });
    expect(s.state).toBe("thinking");
    expect(s.label).toBe("Thinking…");
  });

  it("reads a long first-token wait as Warming up when residency is unknown", () => {
    const s = describeEngine({
      ...base,
      activity: "waiting",
      elapsedMs: WARMING_THRESHOLD_MS + 1100,
    });
    expect(s.state).toBe("warming");
    expect(s.label).toBe(`Warming up… ${Math.floor((WARMING_THRESHOLD_MS + 1100) / 1000)}s`);
  });

  it("reads a long first-token wait as Warming up when the model is NOT resident", () => {
    const s = describeEngine({
      ...base,
      activity: "waiting",
      elapsedMs: WARMING_THRESHOLD_MS + 500,
      modelLoaded: false,
    });
    expect(s.state).toBe("warming");
  });

  it("stays on Thinking past the threshold when the model IS resident", () => {
    // A resident model that hasn't emitted a token yet is crunching the
    // prompt, not cold-loading — saying "Warming up" there would be false.
    const s = describeEngine({
      ...base,
      activity: "waiting",
      elapsedMs: WARMING_THRESHOLD_MS + 500,
      modelLoaded: true,
    });
    expect(s.state).toBe("thinking");
    expect(s.label).toBe(`Thinking… ${Math.floor((WARMING_THRESHOLD_MS + 500) / 1000)}s`);
  });

  it("treats the threshold boundary exactly", () => {
    expect(
      describeEngine({ ...base, activity: "waiting", elapsedMs: WARMING_THRESHOLD_MS - 1 }).state
    ).toBe("thinking");
    expect(
      describeEngine({ ...base, activity: "waiting", elapsedMs: WARMING_THRESHOLD_MS }).state
    ).toBe("warming");
  });

  it("counts seconds while streaming", () => {
    expect(describeEngine({ ...base, activity: "streaming", elapsedMs: 6400 })).toEqual({
      state: "thinking",
      label: "Thinking… 6s",
    });
  });

  it("omits the second count under one second", () => {
    expect(describeEngine({ ...base, activity: "streaming", elapsedMs: 400 }).label).toBe(
      "Thinking…"
    );
  });

  it("never shows the tier prefix on busy states", () => {
    // Per-tool model overrides (qaModel, visionModel) mean the chip cannot
    // attribute a live run to the default tier — so busy labels carry none.
    for (const activity of ["waiting", "streaming"] as const) {
      for (const elapsedMs of [0, 900, WARMING_THRESHOLD_MS + 2000]) {
        const { label } = describeEngine({ ...base, tier: "thorough", activity, elapsedMs });
        expect(label).not.toMatch(/fast|thorough/i);
      }
    }
  });

  it("lets a live run win over a stale non-ok health poll", () => {
    // The activity signal is fresher than the 15s poll; both self-correct.
    // (Also the correct answer when the DEFAULT model is missing but a
    // per-tool override model is present and running.)
    for (const health of ["ollama_down", "model_missing"] as const) {
      const s = describeEngine({ ...base, health, activity: "streaming", elapsedMs: 3000 });
      expect(s.state).toBe("thinking");
    }
  });

  it("shows activity even before the first health poll lands", () => {
    const s = describeEngine({ ...base, health: "unknown", activity: "waiting", elapsedMs: 500 });
    expect(s.state).toBe("thinking");
  });

  it("never leaks model tags, RAM numbers, or engine jargon into a collapsed label", () => {
    // Success measure 7: the default view shows no model tags, RAM numbers, or
    // "Ollama down" language. Sweep the full input space.
    const healths = ["unknown", "ok", "ollama_down", "model_missing"] as const;
    const tiers = ["fast", "thorough", null] as const;
    const activities = ["idle", "waiting", "streaming"] as const;
    const loaded = [undefined, true, false];
    const elapsed = [0, 400, 1200, WARMING_THRESHOLD_MS + 500, 41000];
    for (const health of healths)
      for (const tier of tiers)
        for (const activity of activities)
          for (const modelLoaded of loaded)
            for (const elapsedMs of elapsed) {
              const { label } = describeEngine({ health, tier, activity, elapsedMs, modelLoaded });
              expect(label).not.toMatch(/ollama|gemma|mlx|gguf/i);
              expect(label).not.toMatch(/\d+\s?gb/i);
              expect(label).not.toMatch(/:\w*\d/); // tag-shaped tokens like :e4b / :12b
            }
  });
});

describe("residentForRun", () => {
  const residency = { chat: true, qa: false, vision: true };

  it("attributes a run to its role's residency", () => {
    // The MED-2 case: chat model resident, QA runs a cold 12B override —
    // the warming decision must look at qa, not chat.
    expect(residentForRun("qa", residency, true)).toBe(false);
    expect(residentForRun("chat", residency, false)).toBe(true);
    expect(residentForRun("vision", residency, undefined)).toBe(true);
  });

  it("falls back to the single-model flag without a map, then to unknown", () => {
    expect(residentForRun("qa", undefined, true)).toBe(true);
    expect(residentForRun(null, residency, false)).toBe(false);
    expect(residentForRun(null, undefined, undefined)).toBeUndefined();
  });
});

describe("tierBlurb", () => {
  it("explains each tier in plain language without jargon", () => {
    for (const tier of ["fast", "thorough", null] as const) {
      const blurb = tierBlurb(tier);
      expect(blurb.length).toBeGreaterThan(10);
      expect(blurb).not.toMatch(/ollama|gemma|mlx|gguf|\d+\s?gb/i);
    }
  });
});

describe("shared fix copy", () => {
  it("keeps the engine-down instruction in one place", () => {
    expect(ENGINE_DOWN_FIX).toContain("open -a Ollama");
    expect(ENGINE_DOWN_FIX).toContain("Start menu");
  });

  it("names the exact pull command for a missing model", () => {
    expect(modelMissingFix("gemma4:e4b")).toBe(
      'Model "gemma4:e4b" isn\'t pulled. Run: ollama pull gemma4:e4b'
    );
  });
});
