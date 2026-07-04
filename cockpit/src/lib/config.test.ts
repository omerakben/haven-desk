import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fix 1 (HIGH): getEffectiveConfig() must reject an off-machine baseUrl no
// matter where it came from — the Settings row is gated at write time
// (api/settings/route.ts PUT), but OLLAMA_BASE_URL is read straight from env
// with no allowlist, so a hostile env value used to flow into every model
// call (health checks, chat, embeddings, ...). This pins the read-time gate:
// resolve baseUrl from whatever source, validate with isLocalEngineUrl, and
// fail CLOSED to the hardcoded local default (never throw — the app must
// still boot) with a one-time console.warn naming the rejected value.

const findUnique = vi.fn();
vi.mock("@/lib/db", () => ({
  prisma: { settings: { findUnique: (...a: unknown[]) => findUnique(...a) } },
}));

const ORIGINAL_ENV = { ...process.env };
const LOCAL_DEFAULT = "http://localhost:11434/v1";

async function loadConfig() {
  vi.resetModules();
  return import("./config");
}

describe("getEffectiveConfig baseUrl gate", () => {
  beforeEach(() => {
    findUnique.mockReset();
    findUnique.mockResolvedValue(null); // no Settings row: env/default resolves
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    vi.restoreAllMocks();
  });

  it("rejects a hostile off-machine env baseUrl and falls back to the local default", async () => {
    process.env.OLLAMA_BASE_URL = "https://api.openai.com/v1";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getEffectiveConfig } = await loadConfig();
    const cfg = await getEffectiveConfig();
    expect(cfg.baseUrl).toBe(LOCAL_DEFAULT);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("https://api.openai.com/v1");
  });

  it("rejects a LAN-address env baseUrl (not just public hosts)", async () => {
    process.env.OLLAMA_BASE_URL = "http://192.168.1.50:11434/v1";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getEffectiveConfig } = await loadConfig();
    const cfg = await getEffectiveConfig();
    expect(cfg.baseUrl).toBe(LOCAL_DEFAULT);
  });

  it("keeps a legit localhost env baseUrl untouched, no warning", async () => {
    process.env.OLLAMA_BASE_URL = LOCAL_DEFAULT;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getEffectiveConfig } = await loadConfig();
    const cfg = await getEffectiveConfig();
    expect(cfg.baseUrl).toBe(LOCAL_DEFAULT);
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns only once per process even across multiple calls", async () => {
    process.env.OLLAMA_BASE_URL = "https://evil.example.com/v1";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getEffectiveConfig } = await loadConfig();
    await getEffectiveConfig();
    await getEffectiveConfig();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("also gates a hostile Settings-row baseUrl (defense in depth)", async () => {
    findUnique.mockResolvedValue({ model: null, qaModel: null, baseUrl: "http://10.0.0.5:11434/v1", temperature: null });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getEffectiveConfig } = await loadConfig();
    const cfg = await getEffectiveConfig();
    expect(cfg.baseUrl).toBe(LOCAL_DEFAULT);
  });
});
