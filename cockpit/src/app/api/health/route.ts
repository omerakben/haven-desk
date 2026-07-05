import { checkHealth, modelInList, nativeRoot, type Health } from "@/lib/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Residency probe for the Engine chip: is the configured model actually in
// engine memory? Lets the chip say "Warming up" as a fact (cold load) instead
// of a timing guess. Kept HERE, on the 15s poll, and NOT in assertOllamaReady
// — the per-request gate must stay a single cheap /api/tags probe.
async function probeLoaded(h: Health): Promise<boolean | undefined> {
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
    return modelInList(names, h.model);
  } catch {
    return undefined; // probe failure ≠ engine failure; the chip falls back to time-only
  }
}

export async function GET() {
  // Always 200 with an { ok } flag so the client banner can read it without
  // treating a degraded engine as a failed request.
  const h = await checkHealth();
  const loaded = await probeLoaded(h);
  return Response.json(loaded === undefined ? h : { ...h, loaded });
}
