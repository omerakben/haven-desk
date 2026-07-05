import { assertOllamaReady } from "@/lib/health";
import { getActiveProjectId } from "@/lib/project";
import { streamTextResponse } from "@/lib/ai/streamRoute";
import { buildHarnessSystemPrompt } from "@/lib/harness";
import type { ChatMessage } from "@/lib/ollama";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const notReady = await assertOllamaReady();
  if (notReady) return notReady;

  const { note } = (await req.json().catch(() => ({}))) as { note?: string };
  if (!note || typeof note !== "string" || !note.trim()) {
    return Response.json({ error: "Describe the agentic system to design for." }, { status: 400 });
  }
  if (note.length > 80_000) {
    return Response.json(
      { error: "That's too long — describe one agent system at a time." },
      { status: 413 }
    );
  }

  const projectId = await getActiveProjectId();
  // The system prompt is derived from the HARNESS_DIMENSIONS registry — the
  // section structure it demands is exactly what /api/harness-review gates on.
  const messages: ChatMessage[] = [
    { role: "system", content: buildHarnessSystemPrompt() },
    { role: "user", content: note.trim() },
  ];

  return streamTextResponse({
    messages,
    injectMemory: true,
    memoryProjectId: projectId,
    memoryQuery: note.trim().slice(0, 800), // bounded embed anchor (matches adr-writer)
  });
}
