import { assertOllamaReady } from "@/lib/health";
import { compileTargetPrompt } from "@/lib/optimizer/compile";
import { extractEnvelope } from "@/lib/optimizer/extract";
import {
  getDefaultEffortId,
  getTargetModel,
  getTargetPreset,
  isToggleId,
  type ToggleId,
} from "@/lib/optimizer/targets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PROMPT = 80_000;

type CompileRequest = {
  prompt?: unknown;
  targetId?: unknown;
  effortId?: unknown;
  toggles?: unknown;
  presetId?: unknown;
};

function parseToggles(value: unknown): Partial<Record<ToggleId, boolean>> | Response {
  if (value === undefined || value === null) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return Response.json({ error: "Invalid 'toggles'." }, { status: 400 });
  }

  const toggles: Partial<Record<ToggleId, boolean>> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!isToggleId(key)) return Response.json({ error: `Unknown toggle '${key}'.` }, { status: 400 });
    if (typeof raw !== "boolean") {
      return Response.json({ error: `Toggle '${key}' must be boolean.` }, { status: 400 });
    }
    toggles[key] = raw;
  }
  return toggles;
}

export async function POST(req: Request) {
  const rawBody = await req.json().catch(() => ({}));
  const body = (rawBody && typeof rawBody === "object" && !Array.isArray(rawBody) ? rawBody : {}) as CompileRequest;
  const prompt = typeof body.prompt === "string" ? body.prompt : "";
  if (!prompt.trim()) return Response.json({ error: "Missing 'prompt'." }, { status: 400 });
  if (prompt.length > MAX_PROMPT) {
    return Response.json({ error: "That prompt is too long to optimize." }, { status: 413 });
  }

  const targetId = typeof body.targetId === "string" ? body.targetId : "";
  const target = targetId ? getTargetModel(targetId) : undefined;
  if (!target) return Response.json({ error: "Unknown target model." }, { status: 400 });

  const presetId = typeof body.presetId === "string" && body.presetId.trim() ? body.presetId.trim() : null;
  if (presetId && !getTargetPreset(presetId)) {
    return Response.json({ error: "Unknown preset." }, { status: 400 });
  }

  const effortId = typeof body.effortId === "string" && body.effortId.trim()
    ? body.effortId.trim()
    : getDefaultEffortId(target);
  const effort = target.effortModes.find((mode) => mode.id === effortId);
  if (!effort) return Response.json({ error: "Unknown effort for target model." }, { status: 400 });

  const toggles = parseToggles(body.toggles);
  if (toggles instanceof Response) return toggles;

  const notReady = await assertOllamaReady();
  if (notReady) return notReady;

  let envelope: Awaited<ReturnType<typeof extractEnvelope>>;
  try {
    envelope = await extractEnvelope(prompt, { signal: req.signal });
  } catch {
    return Response.json({ error: "Couldn't process that prompt. Try again." }, { status: 502 });
  }
  const compiled = compileTargetPrompt(envelope, target, { effortId, toggles, presetId });

  return Response.json({
    compiled,
    envelope,
    target: {
      id: target.id,
      label: target.label,
      provider: target.provider,
      effortLabel: effort.label,
      presetLabel: presetId ? getTargetPreset(presetId)?.label ?? null : null,
    },
    chars: compiled.length,
  });
}
