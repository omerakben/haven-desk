import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One durable receipt per explicit Copy or Download (the client calls this on
// the click, never on preview). Records time, target, word count, and a fact
// count — never the fact content. Its own table, covered by export/import.
export async function POST(req: Request) {
  const { target, wordCount, factCount } = (await req.json().catch(() => ({}))) as {
    target?: string;
    wordCount?: number;
    factCount?: number;
  };
  const t = typeof target === "string" && target.trim() ? target.trim().slice(0, 60) : null;
  if (!t) return Response.json({ error: "Missing hand-off target." }, { status: 400 });

  const wc = Number.isFinite(wordCount) ? Math.max(0, Math.trunc(wordCount as number)) : 0;
  const fc = Number.isFinite(factCount) ? Math.max(0, Math.trunc(factCount as number)) : 0;

  const receipt = await prisma.handoffReceipt.create({ data: { target: t, wordCount: wc, factCount: fc } });
  return Response.json({ receipt });
}

export async function GET() {
  const receipts = await prisma.handoffReceipt
    .findMany({ orderBy: { createdAt: "desc" }, take: 20 })
    .catch(() => []);
  return Response.json({ receipts });
}
