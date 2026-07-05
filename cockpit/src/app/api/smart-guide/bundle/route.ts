import { prisma } from "@/lib/db";
import {
  composeFrontierBundle,
  countWords,
  dedupeSpans,
  findLockedOverlaps,
  findSensitiveSpans,
} from "@/lib/smartGuide";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Matches the api/refine + api/result-tasks input cap.
const MAX_TASK = 80_000;

// Compose the hand-off bundle SERVER-SIDE. The client sends only the task and
// a list of fact ids — never fact text — so the vault filter here is the single
// enforcement point: locked (neverShare) facts are stripped before any bundle
// exists, and a client cannot assemble around the lock. No model call.
//
// A Copy/Download click also sends `handoff: { target }`. That turns this same
// call into the ONE atomic hand-off: the bundle is recomposed from the ids at
// click time (never a cached client preview, so an untick just before Copy
// can't ship stale consent) and the receipt is written from server-computed
// counts (never client-reported ones). A plain preview call (no `handoff` key)
// never writes anything.
export async function POST(req: Request) {
  const settings = await prisma.settings
    .findUnique({ where: { id: "singleton" }, select: { smartGuideEnabled: true } })
    .catch(() => null);
  if (!settings?.smartGuideEnabled) {
    return Response.json({ error: "Smart Guide is turned off." }, { status: 403 });
  }

  const { task, factIds, handoff } = (await req.json().catch(() => ({}))) as {
    task?: string;
    factIds?: string[];
    handoff?: { target?: string };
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
  const includedFactCount = facts.length;
  // Locked-fact laundering check: memory-injected local drafts can carry a
  // neverShare fact's content verbatim into the task text (the injection path
  // is deliberately vault-blind), so overlaps get flagged for review right
  // next to the email/phone/card/SSN highlights. Deterministic, best-effort.
  const lockedValues = await prisma.memoryFact
    .findMany({
      where: { neverShare: true, deletedAt: null, status: "active" },
      select: { value: true },
    })
    .then((rows) => rows.map((r) => r.value))
    .catch(() => [] as string[]);
  const sensitiveSpans = dedupeSpans([
    ...findSensitiveSpans(t),
    ...findLockedOverlaps(t, lockedValues),
  ]);

  // No `handoff` key: a debounced preview render. Never persists anything.
  if (!handoff) {
    return Response.json({ bundle, includedFactCount, sensitiveSpans });
  }

  // Allowlisted: the receipt's target is part of the trust ledger, so it only
  // ever records the two real hand-off mechanisms — never free-form metadata.
  const rawTarget = typeof handoff.target === "string" ? handoff.target.trim() : "";
  if (rawTarget !== "clipboard" && rawTarget !== "download") {
    return Response.json({ error: "Unknown hand-off target." }, { status: 400 });
  }
  const target = rawTarget;

  // No `.catch` here on purpose: a failed receipt write fails the whole
  // hand-off (surfaces to the caller as a 500) rather than silently losing the
  // record of what left the machine.
  const receipt = await prisma.handoffReceipt.create({
    data: { target, wordCount: countWords(bundle), factCount: includedFactCount },
  });

  return Response.json({ bundle, includedFactCount, sensitiveSpans, receipt });
}
