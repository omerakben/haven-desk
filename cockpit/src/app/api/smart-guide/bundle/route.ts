import { prisma } from "@/lib/db";
import { composeFrontierBundle, findSensitiveSpans } from "@/lib/smartGuide";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Matches the api/refine + api/result-tasks input cap.
const MAX_TASK = 80_000;

// Compose the hand-off bundle SERVER-SIDE. The client sends only the task and
// a list of fact ids — never fact text — so the vault filter here is the single
// enforcement point: locked (neverShare) facts are stripped before any bundle
// exists, and a client cannot assemble around the lock. No model call.
export async function POST(req: Request) {
  const settings = await prisma.settings
    .findUnique({ where: { id: "singleton" }, select: { smartGuideEnabled: true } })
    .catch(() => null);
  if (!settings?.smartGuideEnabled) {
    return Response.json({ error: "Smart Guide is turned off." }, { status: 403 });
  }

  const { task, factIds } = (await req.json().catch(() => ({}))) as {
    task?: string;
    factIds?: string[];
  };
  const t = typeof task === "string" ? task : "";
  if (!t.trim()) return Response.json({ error: "Add a task to hand off." }, { status: 400 });
  if (t.length > MAX_TASK) {
    return Response.json({ error: "That task is too long to hand off." }, { status: 413 });
  }

  const ids = Array.isArray(factIds) ? factIds.filter((x): x is string => typeof x === "string") : [];
  const facts = ids.length
    ? await prisma.memoryFact
        .findMany({
          where: { id: { in: ids }, neverShare: false, deletedAt: null, status: "active" },
          select: { key: true, value: true },
        })
        .catch(() => [])
    : [];

  const bundle = composeFrontierBundle({ task: t, facts });
  return Response.json({
    bundle,
    includedFactCount: facts.length,
    sensitiveSpans: findSensitiveSpans(t),
  });
}
