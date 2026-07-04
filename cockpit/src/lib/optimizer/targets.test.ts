import { describe, expect, it } from "vitest";

import {
  PROVIDERS,
  TARGET_MODELS,
  TARGET_PRESETS,
  TOGGLE_IDS,
  getDefaultEffortId,
  isToggleId,
} from "@/lib/optimizer/targets";

describe("optimizer target registry", () => {
  it("has unique model ids and cites official guidance for every target", () => {
    const ids = new Set<string>();
    const providers = new Set<string>(PROVIDERS);

    for (const model of TARGET_MODELS) {
      expect(ids.has(model.id), `duplicate model id ${model.id}`).toBe(false);
      ids.add(model.id);
      expect(providers.has(model.provider), `${model.id} has invalid provider`).toBe(true);
      expect(model.effortModes.length, `${model.id} must expose effort choices`).toBeGreaterThan(0);
      expect(model.guidance.length, `${model.id} must cite guidance`).toBeGreaterThan(0);
      expect(model.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      for (const guidance of model.guidance) {
        expect(guidance.rule.trim().length).toBeGreaterThan(0);
        expect(guidance.sourceUrl).toMatch(/^https:\/\/(platform\.claude\.com|ai\.google\.dev|developers\.openai\.com)\//);
      }

      for (const key of Object.keys(model.toggleDefaults)) {
        expect(isToggleId(key), `${model.id} has invalid toggle ${key}`).toBe(true);
      }
      // Not getDefaultEffortId(model) -- that helper falls back on a dangling
      // declared default, which made the old assertion a tautology.
      if (model.defaultEffortId) {
        expect(
          model.effortModes.some((mode) => mode.id === model.defaultEffortId),
          `${model.id} declares defaultEffortId '${model.defaultEffortId}' missing from its effortModes`
        ).toBe(true);
      }
    }
  });

  it("resolves every preset specialCommandId on every model that declares special commands", () => {
    for (const preset of TARGET_PRESETS) {
      for (const commandId of preset.specialCommandIds ?? []) {
        for (const model of TARGET_MODELS) {
          if (!model.specialCommands?.length) continue;
          expect(
            model.specialCommands.some((command) => command.id === commandId),
            `${model.id} declares specialCommands but preset '${preset.id}' command '${commandId}' does not resolve`
          ).toBe(true);
        }
      }
    }
  });

  it("keeps presets wired only to known toggles", () => {
    const valid = new Set<string>(TOGGLE_IDS);
    for (const preset of TARGET_PRESETS) {
      expect(preset.guidanceBlock.trim().length).toBeGreaterThan(0);
      expect(preset.sourceUrl).toMatch(/^https:\/\//);
      for (const key of Object.keys(preset.toggles)) {
        expect(valid.has(key), `${preset.id} has invalid toggle ${key}`).toBe(true);
      }
    }
  });

  it("uses documented per-model default effort overrides", () => {
    const gpt55 = TARGET_MODELS.find((model) => model.id === "gpt-5-5");

    expect(gpt55).toBeDefined();
    expect(getDefaultEffortId(gpt55!)).toBe("medium");
  });
});
