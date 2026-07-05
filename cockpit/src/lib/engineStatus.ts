// Pure state matrix for the Engine Weather chip: turns raw health + run
// activity into the plain-language status a non-technical user reads. The
// collapsed label is guaranteed jargon-free (no model tags, no RAM numbers,
// no "Ollama") — success measure 7 of the master plan; the drift test in
// engineStatus.test.ts sweeps the whole input space for leaks. Raw tags and
// RAM hints belong ONLY behind the chip's Advanced expander.

import { PRESET_BY_TAG, isEmbeddingTag } from "@/lib/models";

import type { EngineRunKind } from "@/lib/engineActivity";

export type EngineResidency = { chat: boolean; qa: boolean; vision: boolean };

export type EngineTier = "fast" | "thorough" | null;
export type EngineActivityPhase = "idle" | "waiting" | "streaming";
export type EngineHealthState = "unknown" | "ok" | "ollama_down" | "model_missing";
export type EngineState =
  | "checking"
  | "ready"
  | "thinking"
  | "warming"
  | "offline"
  | "needs-setup";

export type EngineStatusInput = {
  health: EngineHealthState;
  tier: EngineTier;
  activity: EngineActivityPhase;
  /** Milliseconds since the active run started; ignored when idle. */
  elapsedMs: number;
  /**
   * Whether the default chat model is resident in engine memory (from the
   * health poll's /api/ps probe). true = a long first-token wait is prompt
   * crunching, not a cold load. undefined (older payload, probe failed) falls
   * back to time-only warming.
   */
  modelLoaded?: boolean;
};

export type EngineStatus = {
  state: EngineState;
  /** Collapsed pill text. Plain language only — never a tag or a RAM figure. */
  label: string;
};

// No first token after this long reads as a cold model load ("Warming up")
// rather than ordinary thinking — unless the residency probe says the model
// is already in memory. Health-gate + memory-embed pre-work on a warm model
// can eat a couple of seconds before the first token, so this errs high.
export const WARMING_THRESHOLD_MS = 4000;

// ── Shared fix copy ──────────────────────────────────────────────────────────
// One source for the "engine down" / "model missing" instructions consumed by
// the chip panel, the HealthBanner, and the 503 route guard — three surfaces
// that had already started to drift apart before this constant existed.

export const ENGINE_DOWN_FIX =
  "Ollama isn't running. Start the Ollama app (macOS: open -a Ollama · Windows: launch Ollama from the Start menu)";

export function modelMissingFix(model: string): string {
  return `Model "${model}" isn't pulled. Run: ollama pull ${model}`;
}

/** Map a configured model tag to its plain speed tier via the curated presets. */
export function tierForModel(tag: string | null | undefined): EngineTier {
  if (!tag || isEmbeddingTag(tag)) return null;
  const preset = PRESET_BY_TAG[tag] ?? PRESET_BY_TAG[tag.replace(/:latest$/, "")];
  if (!preset) return null;
  if (preset.tier === "quality") return "thorough";
  if (preset.tier === "light" || preset.tier === "ultra-light") return "fast";
  return null; // embedding presets never chat
}

const TIER_LABEL: Record<Exclude<EngineTier, null>, string> = {
  fast: "Fast",
  thorough: "Thorough",
};

/** One plain sentence per tier for the chip's expanded panel. */
export function tierBlurb(tier: EngineTier): string {
  if (tier === "fast") return "Quick answers for everyday tasks.";
  if (tier === "thorough") return "Slower and more careful — best for rigor.";
  return "A custom model chosen in Settings.";
}

/**
 * Resolve "is the model this run needs resident?" for the warming decision.
 * Attribution first (the run's role in the per-role residency map), then the
 * legacy single-model flag, then undefined (= time-only warming fallback).
 */
export function residentForRun(
  kind: EngineRunKind | null,
  residency: EngineResidency | undefined,
  loaded: boolean | undefined
): boolean | undefined {
  if (kind && residency) return residency[kind];
  return loaded;
}

function seconds(elapsedMs: number): string {
  return elapsedMs >= 1000 ? ` ${Math.floor(elapsedMs / 1000)}s` : "";
}

export function describeEngine(input: EngineStatusInput): EngineStatus {
  const { health, tier, activity, elapsedMs, modelLoaded } = input;

  // A live run is a fresher signal than the 15s health poll: if a request is
  // actually in flight, narrate it. Both directions self-correct — a run
  // against a dead engine errors out in seconds and the health state takes
  // over (the run edges also trigger an immediate re-poll). This is also the
  // right answer when the DEFAULT model is missing but a per-tool override
  // (qaModel, visionModel) is present and running. Busy labels never carry
  // the tier prefix: an override run can't be attributed to the default tier.
  if (activity !== "idle") {
    if (activity === "waiting" && elapsedMs >= WARMING_THRESHOLD_MS && modelLoaded !== true) {
      return { state: "warming", label: `Warming up…${seconds(elapsedMs)}` };
    }
    return { state: "thinking", label: `Thinking…${seconds(elapsedMs)}` };
  }

  if (health === "unknown") return { state: "checking", label: "Checking…" };
  if (health === "ollama_down") return { state: "offline", label: "Not running" };
  if (health === "model_missing") return { state: "needs-setup", label: "Needs setup" };

  const prefix = tier ? `${TIER_LABEL[tier]} · ` : "";
  return { state: "ready", label: `${prefix}Ready` };
}
