import { reviewHarness } from "@/lib/harness";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Deterministic, model-independent coverage review of a harness design doc
// against the published playbook registry. No Ollama needed — this is the
// half of the tool that still works with the engine down.
export async function POST(req: Request) {
  const { text } = (await req.json().catch(() => ({}))) as { text?: string };
  if (!text || typeof text !== "string" || !text.trim()) {
    return Response.json({ error: "Paste a harness design to review." }, { status: 400 });
  }
  if (text.length > 80_000) {
    return Response.json({ error: "That's too long — review one design at a time." }, { status: 413 });
  }
  return Response.json(reviewHarness(text));
}
