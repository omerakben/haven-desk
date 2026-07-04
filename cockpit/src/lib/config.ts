import { prisma } from "@/lib/db";
import { isLocalEngineUrl } from "@/lib/engineUrl";

// Hard fallback used when NO resolved baseUrl passes the local-only gate
// below. Never derived from env — it must stay a trustworthy constant.
const LOCAL_FALLBACK_BASE_URL = "http://localhost:11434/v1";

// Defaults come from env (and ultimately the hard-coded fallbacks). The
// Settings row, when present, overrides these at runtime.
export const DEFAULTS = {
  model: process.env.OLLAMA_MODEL ?? "gemma4:e4b",
  baseUrl: process.env.OLLAMA_BASE_URL ?? LOCAL_FALLBACK_BASE_URL,
  temperature: 0.4,
  // The vision-capable model. gemma4:e4b advertises vision and works via the
  // native /api image path; gemma4:12b-mlx has NO vision. Pinned here so vision
  // keeps working even if the chat default is switched to a text-only model.
  visionModel: process.env.OLLAMA_VISION_MODEL ?? "gemma4:e4b",
  // The embedding model for memory relevance ranking + dedupe. Distinct from the
  // chat model; pulled by scripts/pull-models.sh and also used by Open WebUI RAG.
  embeddingModel: process.env.OLLAMA_EMBED_MODEL ?? "embeddinggemma",
};

export type EffectiveConfig = {
  model: string;
  /** Model for the QA pipeline (rigor); null = use `model`. */
  qaModel: string | null;
  baseUrl: string;
  temperature: number;
  visionModel: string;
  embeddingModel: string;
};

// Warn at most once per process — a rejected baseUrl means a misconfigured
// deployment, not a per-request event worth spamming the log with.
let warnedAboutRejectedBaseUrl = false;

/**
 * Resolve the effective baseUrl and enforce the local-only invariant no
 * matter which source produced it — the Settings row is gated at write time
 * (api/settings/route.ts PUT), but that only protects values set THROUGH the
 * app; the OLLAMA_BASE_URL env var (and, defensively, an already-stored row)
 * are not otherwise checked, and every route reads baseUrl from here. Fails
 * CLOSED to the hardcoded local default and never throws — the app must
 * still boot even with a hostile/misconfigured env.
 */
function resolveBaseUrl(rowBaseUrl: string | null | undefined): string {
  const candidate = rowBaseUrl ?? DEFAULTS.baseUrl;
  if (isLocalEngineUrl(candidate)) return candidate;
  if (!warnedAboutRejectedBaseUrl) {
    warnedAboutRejectedBaseUrl = true;
    console.warn(
      `[config] Rejected non-local engine baseUrl "${candidate}" (must be ` +
        `localhost/127.0.0.1/::1/host.docker.internal). Falling back to ${LOCAL_FALLBACK_BASE_URL}.`
    );
  }
  return LOCAL_FALLBACK_BASE_URL;
}

/** Settings row over env over defaults. Safe before the table is migrated. */
export async function getEffectiveConfig(): Promise<EffectiveConfig> {
  let row: {
    model: string | null;
    qaModel: string | null;
    baseUrl: string | null;
    temperature: number | null;
  } | null = null;
  try {
    row = await prisma.settings.findUnique({ where: { id: "singleton" } });
  } catch {
    // Settings table may not exist yet; fall back to env/defaults.
  }
  return {
    model: row?.model ?? DEFAULTS.model,
    qaModel: row?.qaModel ?? process.env.OLLAMA_QA_MODEL ?? null,
    baseUrl: resolveBaseUrl(row?.baseUrl),
    temperature: row?.temperature ?? DEFAULTS.temperature,
    visionModel: DEFAULTS.visionModel,
    embeddingModel: DEFAULTS.embeddingModel,
  };
}
