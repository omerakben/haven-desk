import { getEffectiveConfig } from "@/lib/config";
import { chatJson } from "@/lib/ollama";

export type PromptEnvelope = {
  goal: string;
  request: string;
  context: string;
  expectedFormat: string;
  limitations: string;
};

export const PROMPT_ENVELOPE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    goal: { type: "string" },
    request: { type: "string" },
    context: { type: "string" },
    expectedFormat: { type: "string" },
    limitations: { type: "string" },
  },
  required: ["goal", "request", "context", "expectedFormat", "limitations"],
} as const;

const FIELD_CAPS: Record<keyof PromptEnvelope, number> = {
  goal: 2_000,
  request: 4_000,
  context: 8_000,
  expectedFormat: 2_000,
  limitations: 2_000,
};

const SYSTEM = `Extract the user's rough prompt into a prompt-engineering envelope.

Return ONLY JSON that matches the schema.

Rules:
- Preserve the user's intent. Do not solve the task.
- Do not invent facts, constraints, personas, tools, output formats, or context.
- If a field is not stated or strongly implied, return an empty string.
- The request field should be the concrete ask in one sentence when possible.
- If the prompt names no output format, expectedFormat must be an empty string.
- If the prompt names no negative constraints or boundaries, limitations must be an empty string.`;

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function cap(value: string, limit: number): string {
  const trimmed = value.trim();
  return trimmed.length > limit ? trimmed.slice(0, limit).trimEnd() : trimmed;
}

export function normalizeEnvelope(value: unknown, rawPrompt: string): PromptEnvelope {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const raw = rawPrompt.trim();
  const envelope: PromptEnvelope = {
    goal: cap(asString(record.goal), FIELD_CAPS.goal),
    request: cap(asString(record.request), FIELD_CAPS.request),
    context: cap(asString(record.context), FIELD_CAPS.context),
    expectedFormat: cap(asString(record.expectedFormat), FIELD_CAPS.expectedFormat),
    limitations: cap(asString(record.limitations), FIELD_CAPS.limitations),
  };
  if (!envelope.request) envelope.request = cap(raw, FIELD_CAPS.request);
  return envelope;
}

export async function extractEnvelope(rawPrompt: string): Promise<PromptEnvelope> {
  const cfg = await getEffectiveConfig();
  const extracted = await chatJson<unknown>(
    [
      { role: "system", content: SYSTEM },
      { role: "user", content: rawPrompt },
    ],
    PROMPT_ENVELOPE_SCHEMA,
    // Envelope extraction is a deterministic schema gate, not a creative rewrite.
    { baseUrl: cfg.baseUrl, model: cfg.model, temperature: 0 }
  );

  return normalizeEnvelope(extracted, rawPrompt);
}
