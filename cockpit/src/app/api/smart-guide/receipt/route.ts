import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Recent hand-off receipts, newest first. Receipts are created atomically
// inside POST /api/smart-guide/bundle (a Copy/Download call carrying a
// `handoff` target) — this route is read-only.
export async function GET() {
  const receipts = await prisma.handoffReceipt
    .findMany({ orderBy: { createdAt: "desc" }, take: 20 })
    .catch(() => []);
  return Response.json({ receipts });
}
