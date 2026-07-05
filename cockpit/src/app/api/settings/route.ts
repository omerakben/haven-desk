import { prisma } from "@/lib/db";
import { getEffectiveConfig } from "@/lib/config";
import { checkHealth } from "@/lib/health";
import { isLocalEngineUrl } from "@/lib/engineUrl";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PERSONAS = new Set(["household", "small-business", "student", "creative", "personal-admin", "skipped"]);

export async function GET(req: Request) {
  // Lean read for flag consumers (the result bar's "Ask a bigger AI" gate,
  // the Smart Guide page): one Settings row lookup, NO engine probe. The full
  // shape below runs getEffectiveConfig + checkHealth — with the engine down
  // that rides a 3s timeout, which a flag read must never pay.
  if (new URL(req.url, "http://n").searchParams.get("lean") === "1") {
    const s = await prisma.settings.findUnique({ where: { id: "singleton" } }).catch(() => null);
    return Response.json({
      hasOwuiKey: !!s?.owuiApiKey,
      smartGuideEnabled: !!s?.smartGuideEnabled,
    });
  }
  const [config, health] = await Promise.all([getEffectiveConfig(), checkHealth()]);
  const s = await prisma.settings.findUnique({ where: { id: "singleton" } }).catch(() => null);
  return Response.json({
    config,
    health,
    hasOwuiKey: !!s?.owuiApiKey,
    smartGuideEnabled: !!s?.smartGuideEnabled,
  });
}

export async function PUT(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    model?: string;
    qaModel?: string;
    baseUrl?: string;
    temperature?: number | string;
    theme?: string;
    owuiApiKey?: string;
    userName?: string;
    persona?: string;
    smartGuideEnabled?: boolean;
  };

  const norm = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const temp =
    body.temperature === "" || body.temperature === null || body.temperature === undefined
      ? null
      : Number(body.temperature);

  if (temp !== null && (Number.isNaN(temp) || temp < 0 || temp > 2)) {
    return Response.json({ error: "Temperature must be between 0 and 2." }, { status: 400 });
  }

  const data: Record<string, unknown> = {};
  // Only touch engine config when those fields are present (the OWUI key form omits them).
  if ("model" in body) data.model = norm(body.model);
  if ("qaModel" in body) data.qaModel = norm(body.qaModel);
  if ("baseUrl" in body) {
    const baseUrl = norm(body.baseUrl);
    if (baseUrl !== null && !isLocalEngineUrl(baseUrl)) {
      return Response.json(
        { error: "Engine URL must be local (localhost / 127.0.0.1 / host.docker.internal). The engine stays on this machine." },
        { status: 400 }
      );
    }
    data.baseUrl = baseUrl; // null clears it back to the default
  }
  if ("temperature" in body) data.temperature = temp;
  if (typeof body.theme === "string" && body.theme) data.theme = body.theme;
  if ("userName" in body) data.userName = norm(body.userName)?.slice(0, 60) ?? null;
  if (typeof body.persona === "string" && PERSONAS.has(body.persona)) data.persona = body.persona;
  if (typeof body.owuiApiKey === "string") data.owuiApiKey = body.owuiApiKey.trim() || null;
  if (typeof body.smartGuideEnabled === "boolean") data.smartGuideEnabled = body.smartGuideEnabled;

  await prisma.settings.upsert({
    where: { id: "singleton" },
    update: data,
    create: { id: "singleton", ...data },
  });

  const config = await getEffectiveConfig();
  return Response.json({ ok: true, config });
}
