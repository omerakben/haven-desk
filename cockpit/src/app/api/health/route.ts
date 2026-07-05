import { getEffectiveConfig } from "@/lib/config";
import { checkHealth, modelInList, nativeRoot, type Health } from "@/lib/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Residency probe for the Engine chip: is the configured model actually in
// engine memory? Lets the chip say "Warming up" as a fact (cold load) instead
// of a timing guess. Kept HERE, on the 15s poll, and NOT in assertOllamaReady
// — the per-request gate must stay a single cheap /api/tags probe.
async function probeResidency(
  h: Health
): Promise<{ loaded: boolean; residency: { chat: boolean; qa: boolean; vision: boolean } } | undefined> {
  if (!h.ok) return undefined;
  try {
    const res = await fetch(`${nativeRoot(h.baseUrl)}/api/ps`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return undefined;
    const data = await res.json();
    const names: string[] = (data?.models ?? []).map(
      (m: { name?: string; model?: string }) => m.name ?? m.model ?? ""
    );
    const cfg = await getEffectiveConfig();
    return {
      loaded: modelInList(names, h.model),
      residency: {
        chat: modelInList(names, cfg.model),
        // No qaModel override means QA runs on the chat model.
        qa: modelInList(names, cfg.qaModel ?? cfg.model),
        vision: modelInList(names, cfg.visionModel),
      },
    };
  } catch {
    return undefined; // probe failure ≠ engine failure; the chip falls back to time-only
  }
}

export async function GET() {
  // Always 200 with an { ok } flag so the client banner can read it without
  // treating a degraded engine as a failed request.
  const h = await checkHealth();
  const probe = await probeResidency(h);
  return Response.json(probe === undefined ? h : { ...h, ...probe });
}
