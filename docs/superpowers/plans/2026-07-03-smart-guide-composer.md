# Smart Guide Composer + never-share vault — implementation plan

> [!IMPORTANT]
> **For agentic workers:** Execute this plan with the `superpowers:subagent-driven-development` skill. Each task is sized for one subagent, carries its own TDD cycle and gate run, and ends in exactly one conventional commit. Do not batch tasks. Follow `superpowers:test-driven-development` (RED before GREEN) inside every task that has a `Test` file. Never relitigate the locked design decisions in the brief.

**Goal.** Add the flagship Smart Guide Composer: a server-composed, frontier-grade prompt bundle the user carries by hand (copy/download), plus a per-fact never-share vault enforced server-side, a durable hand-off receipt, frontier-derived provenance, and an off-by-default kill switch — with zero model calls and zero outbound transmission from the cockpit.

**Architecture.** A pure lib (`src/lib/smartGuide.ts`) assembles the bundle string and scans free-text for secret-shaped spans; a Node route (`POST /api/smart-guide/bundle`) re-fetches the chosen facts server-side (stripping `neverShare` rows) so a client can never assemble around the vault; a receipt route persists one `HandoffReceipt` row per explicit copy/download. A client composer page behind a settings kill-switch drives the include picker, debounced preview, copy/download, and a paste-back path that reuses the existing ideas / result-tasks / memory-learn routes with a `frontierDerived` provenance flag.

**Tech Stack.** Next.js 16 App Router, React 19, TypeScript 6 (strict), Prisma 7 + better-sqlite3 adapter, Tailwind v4 + shadcn primitives, Vitest 4 (unit, `src/**/*.test.ts`, node env), Playwright (e2e, `./e2e/*.spec.ts`, dev server on :3100), lucide-react, sonner.

**Global Constraints.**
- TypeScript strict — no `any` that escapes a cast, no unchecked non-null.
- Theme tokens only (`text-muted-foreground`, `bg-card`, `border-border`, `bg-warning/25`, `text-primary`, `text-destructive`, …); never raw hex/rgb.
- No new dependencies — everything below uses packages already in `package.json`.
- Save-is-explicit — nothing writes to durable state without a user click (no receipt on preview; no pre-checked facts; nothing pre-selected).
- Deterministic gate before persist — the vault filter and the enable check run server-side before any bundle exists; the bundle is pure string assembly, no inference.
- All copy is plain-language (mirror `HOUSE_RULES` tone; no jargon, no model tags).
- Prisma access only via the `prisma` singleton in `src/lib/db.ts` (`import { prisma } from "@/lib/db"`).
- Each task's commit is gated on, from `cockpit/`: `npm run lint`, `npm run test:unit`, `env -u NODE_ENV npm run build`, `npm run test:e2e` (exact script names verified in `cockpit/package.json`).

## Corrections to the brief (repo reality over assumptions)

1. **Export/import coverage of `HandoffReceipt` moves into Task 1, not Task 4.** `src/lib/backupCoverage.test.ts` is a source-grep tripwire that fails the moment a non-excluded model exists in `schema.prisma` without `prisma.handoffReceipt.findMany` in the export route and `m.handoffReceipt` in the import route. Because every task must commit with `test:unit` green, the model and its export/import wiring must land together in Task 1. Task 4 then adds only the receipt *endpoints*.
2. **The enable gate and the fact picker are read client-side via mockable routes, not server-rendered from Prisma.** The house e2e convention (see `e2e/settings.spec.ts`, `e2e/memory-loop.spec.ts`) route-mocks data so specs are DB-state-independent; a server component's Prisma read cannot be mocked by `page.route`. So the composer page is a thin server shell rendering a client `SmartGuide` wrapper that fetches `GET /api/settings` (extended to return `smartGuideEnabled`) for the gate and `GET /api/memory` for the candidate facts (filtered to `status === "active"` client-side). This also keeps `page.tsx` free of a Prisma query.
3. **`noSuggest` is NOT set on the Smart Guide nav item.** `suggestTools` (`src/lib/wizard.ts`) matches the *full label* with word boundaries (`\bsmart guide\b`), so only the exact two-word phrase mints a chip — ordinary prose won't collide, and having the guide surface "Smart Guide" is desirable. `noSuggest` exists to suppress single common verb-labels like "Refine"; it does not apply here.
4. **Validation is manual (no zod).** Every route in the repo hand-parses `await req.json().catch(() => ({}))` with `typeof` guards and returns `Response.json({ error }, { status })`. All new routes follow that exact style.
5. **Input cap uses `413`, matching `api/refine` and `api/result-tasks`** (both cap at `80_000` and return `413`), while the disabled-flag path returns `403` and empty-task returns `400`, per the brief.
6. **`GET /api/memory` already returns full rows** (no `select`), so `neverShare` rides along automatically once the column exists — no change needed to that route for the picker.
7. **Export keeps vault-locked facts (deliberate).** `GET /api/export` reads `memoryFact.findMany({ where: { deletedAt: null } })` with no field selection, so `neverShare` facts and their flag are preserved in the local backup — excluding them would corrupt a restore. The vault only strips facts from the *composer bundle* (`POST /api/smart-guide/bundle`) and any future share/sync surface, never from the user's own local backup. No export change for facts is required.
8. **Local tool injection is intentionally unaffected by the vault.** `rankFacts`/`getMemoryContext` (`src/lib/memory.ts`) must keep injecting locked facts into *local* tool prompts — the vault is a share-surface control, not a local-visibility control. Task 5 adds a source-invariant test asserting `memory.ts` never references `neverShare`.

---

## Task 1 — Schema (db:push) + HandoffReceipt backup coverage

**Files**
- Modify: `cockpit/prisma/schema.prisma`
- Modify: `cockpit/src/app/api/export/route.ts`
- Modify: `cockpit/src/app/api/import/route.ts`
- Test: `cockpit/src/lib/backupCoverage.test.ts` (existing tripwire — must stay green; no edit)

**Interfaces**
- Consumes: `prisma` singleton from `@/lib/db`; existing `upsertAll(model, rows)` helper in the import route.
- Produces: columns `MemoryFact.neverShare`, `MemoryFact.frontierDerived`, `Idea.frontierDerived`, `Settings.smartGuideEnabled`; new model `HandoffReceipt { id, createdAt, target, wordCount, factCount }`; export/import wiring for it.

**Steps**

1. [ ] Add the four booleans and the new model in `schema.prisma`, matching the existing attribute/comment conventions. In `model MemoryFact` (after `pinned Boolean @default(false)`):

   ```prisma
   pinned          Boolean   @default(false)
   neverShare      Boolean   @default(false) // vault lock: stripped server-side before any Smart Guide bundle
   frontierDerived Boolean   @default(false) // provenance: fact suggested from a frontier hand-off answer
   ```

   In `model Idea` (after `favorite Boolean @default(false)`):

   ```prisma
   favorite        Boolean   @default(false)
   frontierDerived Boolean   @default(false) // provenance: content brought back from a frontier hand-off
   ```

   In `model Settings` (after `theme String? @default("system")`):

   ```prisma
   theme             String?  @default("system")
   smartGuideEnabled Boolean  @default(false) // off-by-default kill switch for the Smart Guide surface
   ```

   Append a new model after `model ToolHint { … }`:

   ```prisma
   // Smart Guide hand-off receipt: a durable, structured record written on each
   // explicit Copy or Download — time, chosen target, word count, and a fact
   // count, never the fact content. Its own table (not the best-effort
   // ActivityLog), covered by export/import.
   model HandoffReceipt {
     id        String   @id @default(cuid())
     createdAt DateTime @default(now())
     target    String // "clipboard" | "download" | a provider label
     wordCount Int      @default(0)
     factCount Int      @default(0)

     @@index([createdAt])
   }
   ```

2. [ ] Push the schema (no migration files, per the brief):

   ```bash
   npm run db:push
   ```
   Expected: `Your database is now in sync with your Prisma schema.` and a regenerated client (the `postinstall`/`db:push` path runs `prisma generate`). Existing rows get the boolean defaults; the new table is created empty.

3. [ ] Wire `HandoffReceipt` into `GET /api/export/route.ts`. Extend the destructure + `Promise.all`, `counts`, and `data`:

   ```ts
   const [prompts, templates, emails, ideas, tasks, facts, qaSessions, projects, bugs, goldens, adrs, starters, toolHints, receipts] =
     await Promise.all([
       prisma.prompt.findMany(),
       prisma.template.findMany(),
       prisma.emailDraft.findMany(),
       prisma.idea.findMany(),
       prisma.task.findMany(),
       prisma.memoryFact.findMany({ where: { deletedAt: null } }),
       prisma.qaSession.findMany({ include: { iterations: true } }),
       prisma.project.findMany(),
       prisma.bugReport.findMany(),
       prisma.goldenCase.findMany(),
       prisma.adr.findMany(),
       prisma.starter.findMany(),
       prisma.toolHint.findMany(),
       prisma.handoffReceipt.findMany(),
     ]);
   ```

   In the `counts` object add `receipts: receipts.length,` and in `data` add `receipts` to the object:

   ```ts
   data: { prompts, templates, emails, ideas, tasks, facts, qaSessions, projects, bugs, goldens, adrs, starters, toolHints, receipts },
   ```

4. [ ] Wire the restore into `POST /api/import/route.ts`. After the `record("adrs", …)` line (before the starters block), add:

   ```ts
   record("receipts", await upsertAll(m.handoffReceipt, data.receipts));
   ```

5. [ ] Run the gates. The `backupCoverage.test.ts` tripwire now sees `HandoffReceipt` in the schema and requires both references — they exist, so it stays green.

   ```bash
   npm run lint && npm run test:unit && env -u NODE_ENV npm run build && npm run test:e2e
   ```
   Expected: lint clean; `backup coverage` suite green (now including `HandoffReceipt`); build compiles; e2e suite unchanged and green.

6. [ ] Commit:

   ```bash
   git commit -am "feat(db): never-share + frontier-derived columns, smartGuideEnabled flag, HandoffReceipt model with backup coverage"
   ```

---

## Task 2 — `lib/smartGuide.ts` (pure compose + secret scan), TDD

**Files**
- Create: `cockpit/src/lib/smartGuide.ts`
- Test: `cockpit/src/lib/smartGuide.test.ts`

**Interfaces**
- Produces (exact signatures):
  - `composeFrontierBundle({ task, facts }: { task: string; facts: { key: string | null; value: string }[] }): string`
  - `findSensitiveSpans(text: string): SensitiveSpan[]` where `type SensitiveSpan = { start: number; end: number; kind: "email" | "phone" | "card" | "ssn" }`
  - `countWords(text: string): number`
- Consumes: nothing (pure; safe to import into client components — mirrors the `spec.ts` house-rules style but with zero Ollama calls).

**Steps**

1. [ ] RED — write `src/lib/smartGuide.test.ts` first (mirror the `describe/it/expect` style of `meetingNotes.test.ts` / `memoryLoop.test.ts`):

   ```ts
   import { describe, expect, it } from "vitest";

   import { composeFrontierBundle, countWords, findSensitiveSpans } from "./smartGuide";

   describe("composeFrontierBundle", () => {
     it("renders role, task, constraints and output as one markdown string", () => {
       const b = composeFrontierBundle({ task: "Rewrite this note", facts: [] });
       expect(b).toContain("## Role");
       expect(b).toContain("## Task\nRewrite this note");
       expect(b).toContain("## Constraints");
       expect(b).toContain("## Output");
     });

     it("includes a Context section only when facts are present", () => {
       expect(composeFrontierBundle({ task: "x", facts: [] })).not.toContain("## Context");
       const b = composeFrontierBundle({ task: "x", facts: [{ key: "Tone", value: "Warm and plain" }] });
       expect(b).toContain("## Context");
       expect(b).toContain("- Tone: Warm and plain");
     });

     it("omits an empty key prefix", () => {
       const b = composeFrontierBundle({ task: "x", facts: [{ key: null, value: "No key fact" }] });
       expect(b).toContain("- No key fact");
       expect(b).not.toContain("- : No key fact");
     });
   });

   describe("findSensitiveSpans", () => {
     it("flags email, phone, card and ssn shapes", () => {
       const kinds = (s: string) => findSensitiveSpans(s).map((x) => x.kind);
       expect(kinds("reach me at a.b@example.com")).toContain("email");
       expect(kinds("call 555-123-4567")).toContain("phone");
       expect(kinds("card 4111 1111 1111 1111")).toContain("card");
       expect(kinds("ssn 123-45-6789")).toContain("ssn");
     });

     it("returns spans that index into the text and do not overlap", () => {
       const text = "mail a@b.com now";
       const [span] = findSensitiveSpans(text);
       expect(text.slice(span.start, span.end)).toBe("a@b.com");
       expect(span.kind).toBe("email");
     });

     it("returns [] for clean text", () => {
       expect(findSensitiveSpans("just a normal sentence")).toEqual([]);
     });
   });

   describe("countWords", () => {
     it("counts whitespace-separated tokens and handles blanks", () => {
       expect(countWords("one two three")).toBe(3);
       expect(countWords("   ")).toBe(0);
       expect(countWords("a\n\nb  c")).toBe(3);
     });
   });
   ```

   Run `npm run test:unit` — expect failures (module not found).

2. [ ] GREEN — write `src/lib/smartGuide.ts`. The compose function mirrors `compileSpec`'s `## Role / ## Rules / ## Output` shape and the `HOUSE_RULES` wording, but is pure string assembly:

   ```ts
   // Smart Guide: deterministic, on-device assembly of a frontier-grade hand-off
   // prompt, plus a best-effort scan for secret-shaped strings the user typed by
   // hand. NO model calls — this is pure string work, safe on client or server.
   // The bundle mirrors the PromptSpec kit's role/context/constraints/output
   // contract (see lib/prompts/spec.ts) so a bigger model gets a well-shaped ask.

   export type BundleFact = { key: string | null; value: string };

   export function composeFrontierBundle({
     task,
     facts,
   }: {
     task: string;
     facts: BundleFact[];
   }): string {
     const sections: string[] = [
       "## Role\n" +
         "You are a careful expert assistant. Help with the task below. Work only from what is " +
         "given here; if something needed is missing, say what you would need rather than inventing it.",
     ];

     if (facts.length > 0) {
       const lines = facts.map((f) => `- ${f.key ? `${f.key}: ` : ""}${f.value}`).join("\n");
       sections.push(`## Context\nBackground the person chose to share (treat as true):\n${lines}`);
     }

     sections.push(
       "## Constraints\n" +
         "- Write in plain, everyday language.\n" +
         "- Do not make up names, numbers, dates, or facts that are not provided.\n" +
         "- If the request needs professional (legal, medical, tax) judgment, say so plainly.",
     );
     sections.push(`## Task\n${task.trim()}`);
     sections.push("## Output\nGive one clear, usable answer the person can act on. No preamble.");

     return sections.join("\n\n") + "\n";
   }

   export type SensitiveKind = "email" | "phone" | "card" | "ssn";
   export type SensitiveSpan = { start: number; end: number; kind: SensitiveKind };

   // Best-effort, review-not-guarantee. Ordered so a longer/higher-priority match
   // wins at the same offset (card before phone; the overlap pass keeps the first).
   const PATTERNS: { kind: SensitiveKind; re: RegExp }[] = [
     { kind: "email", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
     { kind: "card", re: /\b(?:\d[ -]?){13,16}\b/g },
     { kind: "ssn", re: /\b\d{3}-\d{2}-\d{4}\b/g },
     { kind: "phone", re: /\b(?:\+?\d{1,2}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g },
   ];

   export function findSensitiveSpans(text: string): SensitiveSpan[] {
     const raw: SensitiveSpan[] = [];
     for (const { kind, re } of PATTERNS) {
       re.lastIndex = 0;
       let m: RegExpExecArray | null;
       while ((m = re.exec(text)) !== null) {
         if (m[0].length === 0) {
           re.lastIndex++;
           continue;
         }
         raw.push({ start: m.index, end: m.index + m[0].length, kind });
       }
     }
     // Earliest start first; at a tie, the longer span wins (card > phone).
     raw.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
     const out: SensitiveSpan[] = [];
     let lastEnd = -1;
     for (const s of raw) {
       if (s.start >= lastEnd) {
         out.push(s);
         lastEnd = s.end;
       }
     }
     return out;
   }

   export function countWords(text: string): number {
     const m = text.trim().match(/\S+/g);
     return m ? m.length : 0;
   }
   ```

3. [ ] Run the gates:

   ```bash
   npm run lint && npm run test:unit && env -u NODE_ENV npm run build && npm run test:e2e
   ```
   Expected: new `smartGuide` suite green; everything else unchanged.

4. [ ] Commit:

   ```bash
   git commit -am "feat(smart-guide): pure bundle composer + secret-span scanner (TDD)"
   ```

---

## Task 3 — Server bundle endpoint `POST /api/smart-guide/bundle`, TDD

**Files**
- Create: `cockpit/src/app/api/smart-guide/bundle/route.ts`
- Test: `cockpit/src/app/api/smart-guide/bundle/route.test.ts`

**Interfaces**
- Consumes: `prisma` from `@/lib/db`; `composeFrontierBundle`, `findSensitiveSpans` from `@/lib/smartGuide`.
- Produces: `POST` handler. Body `{ task: string, factIds: string[] }`. Returns `{ bundle, includedFactCount, sensitiveSpans }`. `403` when `Settings.smartGuideEnabled` is false, `400` on empty task, `413` over 80k.

**Steps**

1. [ ] RED — write `src/app/api/smart-guide/bundle/route.test.ts`, mocking `@/lib/db` (mirror the `vi.mock("@/lib/db", …)` pattern in `memoryLoop.applyMerge.test.ts`):

   ```ts
   import { beforeEach, describe, expect, it, vi } from "vitest";

   const settingsFindUnique = vi.fn();
   const factFindMany = vi.fn();

   vi.mock("@/lib/db", () => ({
     prisma: {
       settings: { findUnique: (...a: unknown[]) => settingsFindUnique(...a) },
       memoryFact: { findMany: (...a: unknown[]) => factFindMany(...a) },
     },
   }));

   import { POST } from "./route";

   function post(body: unknown) {
     return POST(
       new Request("http://localhost/api/smart-guide/bundle", {
         method: "POST",
         headers: { "Content-Type": "application/json" },
         body: JSON.stringify(body),
       }),
     );
   }

   describe("POST /api/smart-guide/bundle", () => {
     beforeEach(() => {
       settingsFindUnique.mockReset();
       factFindMany.mockReset();
     });

     it("403s when Smart Guide is off", async () => {
       settingsFindUnique.mockResolvedValue({ smartGuideEnabled: false });
       expect((await post({ task: "help", factIds: [] })).status).toBe(403);
     });

     it("400s on an empty task", async () => {
       settingsFindUnique.mockResolvedValue({ smartGuideEnabled: true });
       expect((await post({ task: "  ", factIds: [] })).status).toBe(400);
     });

     it("strips locked facts in the DB query and composes the bundle", async () => {
       settingsFindUnique.mockResolvedValue({ smartGuideEnabled: true });
       factFindMany.mockResolvedValue([{ key: "Tone", value: "Warm and plain" }]);

       const res = await post({ task: "Rewrite this. Mail me at a@b.com", factIds: ["f1", "f2"] });
       const data = await res.json();

       expect(res.status).toBe(200);
       expect(factFindMany).toHaveBeenCalledWith(
         expect.objectContaining({
           where: expect.objectContaining({
             id: { in: ["f1", "f2"] },
             neverShare: false,
             deletedAt: null,
             status: "active",
           }),
         }),
       );
       expect(data.includedFactCount).toBe(1);
       expect(data.bundle).toContain("Warm and plain");
       expect(data.bundle).toContain("Rewrite this");
       expect(data.sensitiveSpans.some((s: { kind: string }) => s.kind === "email")).toBe(true);
     });
   });
   ```

   Run `npm run test:unit` — expect failure (route missing).

2. [ ] GREEN — write `src/app/api/smart-guide/bundle/route.ts` (manual validation, `runtime="nodejs"`, `dynamic="force-dynamic"` — the house convention):

   ```ts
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
   ```

3. [ ] Gates:

   ```bash
   npm run lint && npm run test:unit && env -u NODE_ENV npm run build && npm run test:e2e
   ```
   Expected: new bundle-route suite green.

4. [ ] Commit:

   ```bash
   git commit -am "feat(smart-guide): server bundle endpoint enforcing the never-share vault (TDD)"
   ```

---

## Task 4 — Hand-off receipt endpoints `POST`/`GET /api/smart-guide/receipt`

**Files**
- Create: `cockpit/src/app/api/smart-guide/receipt/route.ts`
- Test: `cockpit/src/app/api/smart-guide/receipt/route.test.ts`

**Interfaces**
- Consumes: `prisma` from `@/lib/db`.
- Produces: `POST` (body `{ target: string, wordCount: number, factCount: number }` → creates one `HandoffReceipt`) and `GET` (recent 20, `createdAt` desc → `{ receipts }`). (Export/import coverage already landed in Task 1.)

**Steps**

1. [ ] RED — write `src/app/api/smart-guide/receipt/route.test.ts` (mock `@/lib/db`):

   ```ts
   import { beforeEach, describe, expect, it, vi } from "vitest";

   const create = vi.fn();
   const findMany = vi.fn();

   vi.mock("@/lib/db", () => ({
     prisma: {
       handoffReceipt: {
         create: (...a: unknown[]) => create(...a),
         findMany: (...a: unknown[]) => findMany(...a),
       },
     },
   }));

   import { GET, POST } from "./route";

   function post(body: unknown) {
     return POST(
       new Request("http://localhost/api/smart-guide/receipt", {
         method: "POST",
         headers: { "Content-Type": "application/json" },
         body: JSON.stringify(body),
       }),
     );
   }

   describe("smart-guide receipt route", () => {
     beforeEach(() => {
       create.mockReset();
       findMany.mockReset();
       create.mockResolvedValue({ id: "r1" });
     });

     it("400s without a target", async () => {
       expect((await post({ wordCount: 10, factCount: 1 })).status).toBe(400);
       expect(create).not.toHaveBeenCalled();
     });

     it("creates a receipt with sanitized counts", async () => {
       await post({ target: "clipboard", wordCount: 42.9, factCount: -3 });
       expect(create).toHaveBeenCalledWith({
         data: { target: "clipboard", wordCount: 42, factCount: 0 },
       });
     });

     it("GET lists the 20 most recent, newest first", async () => {
       findMany.mockResolvedValue([{ id: "r1" }]);
       const res = await GET();
       expect(findMany).toHaveBeenCalledWith({ orderBy: { createdAt: "desc" }, take: 20 });
       expect((await res.json()).receipts).toEqual([{ id: "r1" }]);
     });
   });
   ```

2. [ ] GREEN — write `src/app/api/smart-guide/receipt/route.ts`:

   ```ts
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
   ```

3. [ ] Gates:

   ```bash
   npm run lint && npm run test:unit && env -u NODE_ENV npm run build && npm run test:e2e
   ```

4. [ ] Commit:

   ```bash
   git commit -am "feat(smart-guide): durable hand-off receipt endpoints (TDD)"
   ```

---

## Task 5 — Memory PATCH accepts `neverShare` + local-injection invariant

**Files**
- Modify: `cockpit/src/app/api/memory/[id]/route.ts`
- Test: `cockpit/src/lib/memory.neverShare.test.ts`

**Interfaces**
- Consumes: existing `PATCH` body-parse in `memory/[id]/route.ts`.
- Produces: `PATCH` now accepts `neverShare?: boolean`; invariant test guarding that `memory.ts` never gates local injection on the vault flag.

**Steps**

1. [ ] RED — write `src/lib/memory.neverShare.test.ts` (source-grep invariant, same style as `backupCoverage.test.ts`):

   ```ts
   import { readFileSync } from "fs";
   import { join } from "path";

   import { describe, expect, it } from "vitest";

   // Invariant: the never-share vault is a SHARE-surface control only. Local tool
   // injection (rankFacts / getMemoryContext) must keep injecting locked facts, so
   // memory.ts must never filter or select on neverShare — the vault lives in the
   // Smart Guide bundle endpoint, not here.
   describe("local memory injection ignores the vault flag", () => {
     it("memory.ts never references neverShare", () => {
       const src = readFileSync(join(__dirname, "memory.ts"), "utf8");
       expect(src).not.toMatch(/neverShare/);
     });
   });
   ```

   `npm run test:unit` passes immediately (memory.ts has no `neverShare` yet) — this is a guardrail that fails only if a later change wrongly couples them.

2. [ ] Extend the `PATCH` body type in `memory/[id]/route.ts` — add `neverShare?: boolean;` to the parsed shape:

   ```ts
   const body = (await req.json().catch(() => ({}))) as {
     status?: string;
     pinned?: boolean;
     value?: string;
     key?: string;
     category?: string;
     projectId?: string | null;
     restore?: boolean;
     neverShare?: boolean;
   };
   ```

3. [ ] In the `data` assembly block (alongside `if (typeof body.pinned === "boolean") data.pinned = body.pinned;`), add:

   ```ts
   if (typeof body.neverShare === "boolean") data.neverShare = body.neverShare;
   ```

   This routes through the existing `updateMany({ where: { id, deletedAt: null }, data })` path, so a trashed fact can't be silently re-locked and the empty-`data` guard still applies. No re-embed (the flag doesn't change meaning).

4. [ ] Gates:

   ```bash
   npm run lint && npm run test:unit && env -u NODE_ENV npm run build && npm run test:e2e
   ```

5. [ ] Commit:

   ```bash
   git commit -am "feat(memory): PATCH accepts neverShare; guard local injection against the vault"
   ```

---

## Task 6 — `learnFromText` frontier provenance + `/api/memory/learn` flag

**Files**
- Modify: `cockpit/src/lib/memoryLoop.ts`
- Modify: `cockpit/src/app/api/memory/learn/route.ts`
- Test: `cockpit/src/lib/memoryLoop.provenance.test.ts`

**Interfaces**
- Existing signature (extended): `learnFromText(args: { text: string; projectId: string | null; frontierDerived?: boolean }): Promise<LearnResult>`.
- `POST /api/memory/learn` now reads `frontierDerived?: boolean` and threads it through.

**Steps**

1. [ ] RED — write `src/lib/memoryLoop.provenance.test.ts` (mirror `memoryLoop.applyMerge.test.ts` mocking):

   ```ts
   import { beforeEach, describe, expect, it, vi } from "vitest";

   const findMany = vi.fn();
   const create = vi.fn();
   vi.mock("@/lib/db", () => ({
     prisma: {
       memoryFact: {
         findMany: (...a: unknown[]) => findMany(...a),
         create: (...a: unknown[]) => create(...a),
       },
     },
   }));

   const chatJson = vi.fn();
   vi.mock("@/lib/ollama", () => ({ chat: vi.fn(), chatJson: (...a: unknown[]) => chatJson(...a) }));
   vi.mock("@/lib/config", () => ({ getEffectiveConfig: vi.fn(async () => ({ model: "m", baseUrl: "b" })) }));
   vi.mock("@/lib/embeddings", async (importOriginal) => {
     const actual = await importOriginal<typeof import("./embeddings")>();
     return { ...actual, embedDocuments: vi.fn(async () => { throw new Error("no embed"); }) };
   });

   import { learnFromText } from "./memoryLoop";

   describe("learnFromText frontier provenance", () => {
     beforeEach(() => {
       findMany.mockReset();
       create.mockReset();
       chatJson.mockReset();
       findMany.mockResolvedValue([]);
       create.mockResolvedValue({});
       chatJson.mockResolvedValue({ facts: [{ value: "Uses a warm tone", category: "preference" }] });
     });

     it("stamps new pending facts frontierDerived:true when set", async () => {
       await learnFromText({ text: "The reply used a warm tone.", projectId: null, frontierDerived: true });
       expect(create).toHaveBeenCalledWith(
         expect.objectContaining({
           data: expect.objectContaining({ frontierDerived: true, status: "pending", source: "ai" }),
         }),
       );
     });

     it("defaults frontierDerived to false", async () => {
       await learnFromText({ text: "note", projectId: null });
       expect(create).toHaveBeenCalledWith(
         expect.objectContaining({ data: expect.objectContaining({ frontierDerived: false }) }),
       );
     });
   });
   ```

   `npm run test:unit` — expect failure (arg + create field missing).

2. [ ] GREEN — update `learnFromText` in `memoryLoop.ts`. Extend the signature and destructure:

   ```ts
   export async function learnFromText(args: {
     text: string;
     projectId: string | null;
     frontierDerived?: boolean;
   }): Promise<LearnResult> {
     const { text, projectId, frontierDerived } = args;
     const derived = Boolean(frontierDerived);
     const candidates = await extractAndClassify(text);
     if (candidates.length === 0) return { created: 0, merges: 0, skipped: 0, candidates: [] };
   ```

   In the **merge** `create` (the `if (best)` branch), add `frontierDerived: derived` to `data`:

   ```ts
   await prisma.memoryFact.create({
     data: {
       value: merged.slice(0, 500),
       category,
       source: "ai",
       status: "pending",
       projectId,
       mergedIntoId: match.id,
       embedding: cvec ? serializeVector(cvec) : null,
       frontierDerived: derived,
     },
   });
   ```

   In the **new-candidate** `create` (the `else` branch), add it too:

   ```ts
   await prisma.memoryFact.create({
     data: {
       value: c.value.slice(0, 500),
       category: c.category,
       source: "ai",
       status: "pending",
       projectId,
       embedding: cvec ? serializeVector(cvec) : null,
       frontierDerived: derived,
     },
   });
   ```

   `learnFromActivity` calls `learnFromText({ text, projectId })` unchanged — activity-derived facts are local, not frontier, so they correctly default to `false`.

3. [ ] Thread the flag through `POST /api/memory/learn/route.ts`. Update the parse and the call:

   ```ts
   const { text, frontierDerived } = (await req.json().catch(() => ({}))) as {
     text?: string;
     frontierDerived?: boolean;
   };
   if (!text || typeof text !== "string" || !text.trim()) {
     return Response.json({ error: "Paste some text to learn from." }, { status: 400 });
   }

   const projectId = await getActiveProjectId();
   try {
     const result = await learnFromText({
       text: text.trim(),
       projectId,
       frontierDerived: frontierDerived === true,
     });
   ```

   (leave the rest of the handler untouched.)

4. [ ] Gates:

   ```bash
   npm run lint && npm run test:unit && env -u NODE_ENV npm run build && npm run test:e2e
   ```
   The existing `memoryLoop.test.ts` (pure `tokenize`/`jaccard`/`dedupeCap`) stays green.

5. [ ] Commit:

   ```bash
   git commit -am "feat(memory): thread frontier-derived provenance through learnFromText + /api/memory/learn (TDD)"
   ```

---

## Task 7 — Ideas POST persists `frontierDerived`

**Files**
- Modify: `cockpit/src/app/api/ideas/route.ts`
- Test: `cockpit/src/app/api/ideas/route.test.ts`

**Interfaces**
- `POST /api/ideas` body extended with `frontierDerived?: boolean`; persisted onto `Idea.frontierDerived`.

**Steps**

1. [ ] RED — write `src/app/api/ideas/route.test.ts` (mock `@/lib/db`, `@/lib/project`, `@/lib/uploads`):

   ```ts
   import { beforeEach, describe, expect, it, vi } from "vitest";

   const create = vi.fn();
   vi.mock("@/lib/db", () => ({ prisma: { idea: { create: (...a: unknown[]) => create(...a) } } }));
   vi.mock("@/lib/project", () => ({ getActiveProjectId: vi.fn(async () => null) }));
   vi.mock("@/lib/uploads", () => ({ saveDataUrlImage: vi.fn(async () => null) }));

   import { POST } from "./route";

   function post(body: unknown) {
     return POST(
       new Request("http://localhost/api/ideas", {
         method: "POST",
         headers: { "Content-Type": "application/json" },
         body: JSON.stringify(body),
       }),
     );
   }

   describe("POST /api/ideas provenance", () => {
     beforeEach(() => {
       create.mockReset();
       create.mockResolvedValue({ id: "i1" });
     });

     it("persists frontierDerived when the client sends it", async () => {
       await post({ content: "A frontier answer", frontierDerived: true });
       expect(create).toHaveBeenCalledWith(
         expect.objectContaining({ data: expect.objectContaining({ frontierDerived: true }) }),
       );
     });

     it("defaults frontierDerived to false", async () => {
       await post({ content: "An ordinary note" });
       expect(create).toHaveBeenCalledWith(
         expect.objectContaining({ data: expect.objectContaining({ frontierDerived: false }) }),
       );
     });
   });
   ```

2. [ ] GREEN — update `ideas/route.ts`. Extend the parsed body and the `create` data:

   ```ts
   const { title, topic, content, image, frontierDerived } = (await req.json().catch(() => ({}))) as {
     title?: string;
     topic?: string;
     content?: string;
     image?: string;
     frontierDerived?: boolean;
   };
   ```

   In the `prisma.idea.create({ data: { … } })` call, add `frontierDerived: frontierDerived === true,`:

   ```ts
   const idea = await prisma.idea.create({
     data: {
       title: t,
       topic: (typeof topic === "string" && topic.trim() ? topic.trim() : t ?? content.trim()).slice(0, 200),
       content: content.trim(),
       imagePath,
       projectId,
       frontierDerived: frontierDerived === true,
     },
   });
   ```

3. [ ] Gates:

   ```bash
   npm run lint && npm run test:unit && env -u NODE_ENV npm run build && npm run test:e2e
   ```

4. [ ] Commit:

   ```bash
   git commit -am "feat(ideas): persist frontier-derived provenance on save (TDD)"
   ```

---

## Task 8 — Composer page, nav + manual entries, settings flag plumbing

**Files**
- Modify: `cockpit/src/app/api/settings/route.ts` (GET returns `smartGuideEnabled`; PUT accepts it)
- Create: `cockpit/src/app/tools/smart-guide/page.tsx`
- Create: `cockpit/src/components/smart-guide/SmartGuide.tsx`
- Create: `cockpit/src/components/smart-guide/EnableSmartGuide.tsx`
- Create: `cockpit/src/components/smart-guide/SmartGuideComposer.tsx`
- Modify: `cockpit/src/lib/nav.tsx`
- Modify: `cockpit/src/lib/manual.ts`
- Test (drift tripwires, no edit): `cockpit/src/lib/nav.test.ts`, `cockpit/src/lib/wizard.test.ts`

**Interfaces**
- Consumes: `GET /api/settings` (gate), `GET /api/memory` (facts), `POST /api/smart-guide/bundle`, `POST /api/smart-guide/receipt`, `POST /api/ideas`, `POST /api/memory/learn`; `useIsMac()` from `@/hooks/useIsMac`; `downloadText(filename, text, mime)` from `@/lib/download`; `countWords`, `SensitiveSpan` from `@/lib/smartGuide`; `deriveNoteTitle(text, fallback)` from `@/lib/resultTitle`; `ExtractTasksButton({ text, label })`.
- Produces: `/tools/smart-guide` route; nav + manual registration; settings `smartGuideEnabled` read/write.

**Steps**

1. [ ] Extend `GET /api/settings/route.ts` to expose the flag (the `s` row is already fetched). Change the GET return:

   ```ts
   export async function GET() {
     const [config, health] = await Promise.all([getEffectiveConfig(), checkHealth()]);
     const s = await prisma.settings.findUnique({ where: { id: "singleton" } }).catch(() => null);
     return Response.json({
       config,
       health,
       hasOwuiKey: !!s?.owuiApiKey,
       smartGuideEnabled: !!s?.smartGuideEnabled,
     });
   }
   ```

   In `PUT`, extend the parsed body and add the assignment (alongside the other `if ("x" in body)` guards):

   ```ts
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
   ```

   ```ts
   if (typeof body.smartGuideEnabled === "boolean") data.smartGuideEnabled = body.smartGuideEnabled;
   ```

2. [ ] Register the nav item. In `nav.tsx`, add `Rocket` to the lucide import list, and add the item to `NAV_ITEMS` in the **Write** group (after the Refine entry). No `professional`, no `noSuggest` (see Corrections #3):

   ```tsx
   import {
     LayoutDashboard,
     Wand2,
     // …existing…
     Sparkles,
     Rocket,
     Settings as SettingsIcon,
     type LucideIcon,
   } from "lucide-react";
   ```

   ```tsx
   { href: "/tools/smart-guide", label: "Smart Guide", icon: Rocket, group: "write", desc: "Hand a hard task to a bigger AI — composed on your machine.", keywords: "ask a bigger ai frontier chatgpt claude gemini hand off compose escalate copy download" },
   ```

3. [ ] Add the manual entry in `manual.ts` (required — `wizard.test.ts` fails without an entry for every everyday tool with a `desc`). Add after the `"/tools/refine"` entry:

   ```ts
   "/tools/smart-guide": {
     howTo: "When a task is bigger than the local model, compose a ready-to-paste prompt on your machine, tick which facts to include (locked ones can't leave), copy or download it, then paste the answer back to save as a note or turn into tasks. Nothing is sent for you.",
     examples: ["Hand off a tricky contract clause", "Bring a frontier answer back as tasks"],
   },
   ```

4. [ ] Create the server shell `src/app/tools/smart-guide/page.tsx` (thin; gate + facts are client-fetched per Corrections #2):

   ```tsx
   import { SmartGuide } from "@/components/smart-guide/SmartGuide";

   export const runtime = "nodejs";
   export const dynamic = "force-dynamic";

   export default function SmartGuidePage() {
     return (
       <div className="mx-auto w-full max-w-3xl">
         <SmartGuide />
       </div>
     );
   }
   ```

5. [ ] Create the gate wrapper `src/components/smart-guide/SmartGuide.tsx`:

   ```tsx
   "use client";

   import { useEffect, useState } from "react";

   import { EnableSmartGuide } from "./EnableSmartGuide";
   import { SmartGuideComposer } from "./SmartGuideComposer";

   export function SmartGuide() {
     const [enabled, setEnabled] = useState<boolean | null>(null);

     useEffect(() => {
       let active = true;
       fetch("/api/settings")
         .then((r) => r.json())
         .then((d: { smartGuideEnabled?: boolean }) => {
           if (active) setEnabled(Boolean(d.smartGuideEnabled));
         })
         .catch(() => {
           if (active) setEnabled(false);
         });
       return () => {
         active = false;
       };
     }, []);

     if (enabled === null) return <p className="text-sm text-muted-foreground">Loading…</p>;
     return enabled ? <SmartGuideComposer /> : <EnableSmartGuide onEnabled={() => setEnabled(true)} />;
   }
   ```

6. [ ] Create the one-screen kill-switch `src/components/smart-guide/EnableSmartGuide.tsx`:

   ```tsx
   "use client";

   import { useState } from "react";
   import { ShieldCheck } from "lucide-react";
   import { toast } from "sonner";

   import { Button } from "@/components/ui/button";

   export function EnableSmartGuide({ onEnabled }: { onEnabled: () => void }) {
     const [saving, setSaving] = useState(false);

     async function enable() {
       setSaving(true);
       try {
         const res = await fetch("/api/settings", {
           method: "PUT",
           headers: { "Content-Type": "application/json" },
           body: JSON.stringify({ smartGuideEnabled: true }),
         });
         if (!res.ok) throw new Error();
         onEnabled();
       } catch {
         toast.error("Couldn't turn it on");
       } finally {
         setSaving(false);
       }
     }

     return (
       <div className="space-y-5">
         <div className="flex items-center gap-2">
           <ShieldCheck className="h-5 w-5 text-primary" />
           <h1 className="text-2xl font-semibold tracking-tight">Smart Guide</h1>
         </div>
         <p className="text-muted-foreground">
           When a task is bigger than the local model, Smart Guide composes a clear prompt on this
           machine for you to carry to a bigger AI by hand. It is off until you turn it on.
         </p>
         <div className="rounded-lg border border-border bg-card p-4 text-sm">
           <p className="font-medium">What leaves your machine</p>
           <p className="mt-1 text-muted-foreground">
             Only the text you personally copy or download and paste into your own AI account.
           </p>
           <p className="mt-3 font-medium">What never leaves</p>
           <p className="mt-1 text-muted-foreground">
             Nothing is sent by the app. No link is opened for you. Facts you lock in Memory are
             stripped before the prompt is even built, and no answer comes back on its own.
           </p>
           <p className="mt-3 font-medium">On macOS</p>
           <p className="mt-1 text-muted-foreground">
             Copied text can sync to your other Apple devices through iCloud, so Download stays the
             default here.
           </p>
         </div>
         <Button onClick={enable} disabled={saving}>
           {saving ? "Turning on…" : "Turn on Smart Guide"}
         </Button>
       </div>
     );
   }
   ```

7. [ ] Create the composer `src/components/smart-guide/SmartGuideComposer.tsx` (include picker all-unchecked, locked disabled with a lock icon; debounced server preview; sensitive-span highlight; Copy/Download with mac emphasis + clipboard note; receipts list; paste-back with three actions):

   ```tsx
   "use client";

   import { useEffect, useRef, useState } from "react";
   import { Check, Copy, Download, ListPlus, Lock, Sparkles, StickyNote } from "lucide-react";
   import { toast } from "sonner";

   import { Button } from "@/components/ui/button";
   import { Textarea } from "@/components/ui/textarea";
   import { Label } from "@/components/ui/label";
   import { Card, CardContent } from "@/components/ui/card";
   import { ExtractTasksButton } from "@/components/tools/ExtractTasksButton";
   import { useIsMac } from "@/hooks/useIsMac";
   import { downloadText } from "@/lib/download";
   import { countWords, type SensitiveSpan } from "@/lib/smartGuide";
   import { deriveNoteTitle } from "@/lib/resultTitle";

   type FactDTO = { id: string; key: string | null; value: string; neverShare: boolean };
   type MemoryRow = FactDTO & { status: string };
   type Receipt = { id: string; createdAt: string; target: string; wordCount: number; factCount: number };

   function renderTask(task: string, spans: SensitiveSpan[]) {
     if (spans.length === 0) return task;
     const out: React.ReactNode[] = [];
     let cursor = 0;
     spans.forEach((s, i) => {
       if (s.start > cursor) out.push(task.slice(cursor, s.start));
       out.push(
         <mark key={i} className="rounded bg-warning/25 px-0.5" title={`Looks like a ${s.kind} — review before you share`}>
           {task.slice(s.start, s.end)}
         </mark>,
       );
       cursor = s.end;
     });
     if (cursor < task.length) out.push(task.slice(cursor));
     return out;
   }

   export function SmartGuideComposer() {
     const isMac = useIsMac();
     const [facts, setFacts] = useState<FactDTO[]>([]);
     const [task, setTask] = useState("");
     const [checked, setChecked] = useState<Set<string>>(new Set());
     const [bundle, setBundle] = useState("");
     const [spans, setSpans] = useState<SensitiveSpan[]>([]);
     const [included, setIncluded] = useState(0);
     const [receipts, setReceipts] = useState<Receipt[]>([]);
     const [pasteBack, setPasteBack] = useState("");
     const [savedNote, setSavedNote] = useState(false);
     const busyRef = useRef(false);

     // Candidate facts — client-fetched (hermetic for e2e), filtered to active.
     useEffect(() => {
       let active = true;
       fetch("/api/memory")
         .then((r) => r.json())
         .then((d: { facts?: MemoryRow[] }) => {
           if (!active) return;
           setFacts(
             (d.facts ?? [])
               .filter((f) => f.status === "active")
               .map((f) => ({ id: f.id, key: f.key, value: f.value, neverShare: f.neverShare })),
           );
         })
         .catch(() => {});
       return () => {
         active = false;
       };
     }, []);

     // Recent hand-offs.
     useEffect(() => {
       let active = true;
       fetch("/api/smart-guide/receipt")
         .then((r) => r.json())
         .then((d: { receipts?: Receipt[] }) => {
           if (active) setReceipts(d.receipts ?? []);
         })
         .catch(() => {});
       return () => {
         active = false;
       };
     }, []);

     // Debounced server-composed preview: the SERVER strips locked facts, so this
     // is exactly what a Copy/Download would carry. Never persists anything.
     useEffect(() => {
       const t = task.trim();
       if (!t) {
         setBundle("");
         setSpans([]);
         setIncluded(0);
         return;
       }
       const ids = [...checked];
       const handle = setTimeout(async () => {
         try {
           const res = await fetch("/api/smart-guide/bundle", {
             method: "POST",
             headers: { "Content-Type": "application/json" },
             body: JSON.stringify({ task: t, factIds: ids }),
           });
           const data = (await res.json().catch(() => ({}))) as {
             bundle?: string;
             sensitiveSpans?: SensitiveSpan[];
             includedFactCount?: number;
           };
           if (!res.ok) {
             setBundle("");
             return;
           }
           setBundle(data.bundle ?? "");
           setSpans(data.sensitiveSpans ?? []);
           setIncluded(data.includedFactCount ?? 0);
         } catch {
           /* preview is best-effort */
         }
       }, 350);
       return () => clearTimeout(handle);
     }, [task, checked]);

     function toggle(f: FactDTO) {
       if (f.neverShare) return; // locked — the server strips it anyway
       setChecked((prev) => {
         const next = new Set(prev);
         if (next.has(f.id)) next.delete(f.id);
         else next.add(f.id);
         return next;
       });
     }

     async function writeReceipt(target: string) {
       try {
         const res = await fetch("/api/smart-guide/receipt", {
           method: "POST",
           headers: { "Content-Type": "application/json" },
           body: JSON.stringify({ target, wordCount: countWords(bundle), factCount: included }),
         });
         const data = (await res.json().catch(() => ({}))) as { receipt?: Receipt };
         if (data.receipt) setReceipts((prev) => [data.receipt as Receipt, ...prev].slice(0, 20));
       } catch {
         /* receipt is best-effort; never block the hand-off */
       }
     }

     async function copy() {
       if (!bundle) return;
       try {
         await navigator.clipboard.writeText(bundle);
       } catch {
         toast.error("Couldn't copy — try Download");
         return;
       }
       await writeReceipt("clipboard");
       toast.success("Copied — paste it into your AI");
     }

     async function download() {
       if (!bundle) return;
       downloadText("haven-desk-handoff.md", bundle, "text/markdown;charset=utf-8");
       await writeReceipt("download");
       toast.success("Downloaded haven-desk-handoff.md");
     }

     async function saveNote() {
       const snapshot = pasteBack;
       if (!snapshot.trim() || savedNote || busyRef.current) return;
       busyRef.current = true;
       try {
         const res = await fetch("/api/ideas", {
           method: "POST",
           headers: { "Content-Type": "application/json" },
           body: JSON.stringify({
             title: deriveNoteTitle(snapshot, "Frontier answer"),
             content: snapshot,
             frontierDerived: true,
           }),
         });
         const data = await res.json().catch(() => ({}));
         if (!res.ok) throw new Error(data.error || "Couldn't save");
         setSavedNote(true);
         toast.success("Saved as a note", {
           action: { label: "Open", onClick: () => { window.location.href = "/tools/notes"; } },
         });
       } catch (e) {
         toast.error(e instanceof Error ? e.message : "Couldn't save");
       } finally {
         busyRef.current = false;
       }
     }

     async function suggestFacts() {
       const snapshot = pasteBack;
       if (!snapshot.trim() || busyRef.current) return;
       busyRef.current = true;
       try {
         const res = await fetch("/api/memory/learn", {
           method: "POST",
           headers: { "Content-Type": "application/json" },
           body: JSON.stringify({ text: snapshot, frontierDerived: true }),
         });
         const data = await res.json().catch(() => ({}));
         if (!res.ok) throw new Error(data.error || "Nothing to learn");
         toast.success(`Suggested ${data.created ?? 0} fact(s) — review in Memory`);
       } catch (e) {
         toast.error(e instanceof Error ? e.message : "Nothing to learn");
       } finally {
         busyRef.current = false;
       }
     }

     const downloadPrimary = isMac;

     return (
       <div className="space-y-6">
         <div>
           <h1 className="text-2xl font-semibold tracking-tight">Smart Guide</h1>
           <p className="mt-1 text-muted-foreground">
             Compose a prompt on your machine, carry it to a bigger AI by hand, and bring the answer
             back. Nothing is sent for you.
           </p>
         </div>

         <div className="space-y-1.5">
           <Label htmlFor="sg-task">What do you need help with?</Label>
           <Textarea
             id="sg-task"
             rows={5}
             value={task}
             onChange={(e) => setTask(e.target.value)}
             placeholder="Paste the task the local model couldn't handle — a contract clause, a hard email…"
           />
           {spans.length > 0 && (
             <div className="rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">
               <p className="mb-1 text-xs font-medium text-muted-foreground">
                 Looks like personal info you typed — review before you share:
               </p>
               <p className="whitespace-pre-wrap break-words">{renderTask(task, spans)}</p>
             </div>
           )}
         </div>

         <div className="space-y-2">
           <p className="text-sm font-medium">Include facts (nothing is ticked for you)</p>
           {facts.length === 0 ? (
             <p className="text-sm text-muted-foreground">No saved facts yet.</p>
           ) : (
             <div className="space-y-1.5">
               {facts.map((f) => (
                 <label
                   key={f.id}
                   className="flex items-center gap-3 rounded-md border border-border bg-card px-3 py-2 text-sm"
                 >
                   <input
                     type="checkbox"
                     className="h-4 w-4 shrink-0"
                     checked={checked.has(f.id)}
                     disabled={f.neverShare}
                     onChange={() => toggle(f)}
                     aria-label={`Include fact: ${f.value.slice(0, 40)}`}
                   />
                   <span className={f.neverShare ? "flex-1 text-muted-foreground" : "flex-1"}>
                     {f.key ? `${f.key}: ` : ""}
                     {f.value}
                   </span>
                   {f.neverShare && (
                     <span className="flex items-center gap-1 text-xs text-muted-foreground">
                       <Lock className="h-3.5 w-3.5" /> Locked
                     </span>
                   )}
                 </label>
               ))}
             </div>
           )}
         </div>

         <div className="space-y-2">
           <p className="text-sm font-medium">Preview — exactly what will be shared</p>
           <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/40 p-3 text-sm">
             {bundle || "Type a task above to build the hand-off."}
           </pre>
           {bundle && (
             <p className="text-xs text-muted-foreground">
               {included} fact{included === 1 ? "" : "s"} included · {countWords(bundle)} words
             </p>
           )}
         </div>

         <div className="flex flex-wrap items-center gap-2">
           <Button variant={downloadPrimary ? "default" : "outline"} onClick={download} disabled={!bundle}>
             <Download className="mr-1.5 h-4 w-4" /> Download .md
           </Button>
           <Button variant={downloadPrimary ? "outline" : "default"} onClick={copy} disabled={!bundle}>
             <Copy className="mr-1.5 h-4 w-4" /> Copy
           </Button>
           {isMac && (
             <span className="text-xs text-muted-foreground">
               On macOS, copied text can sync to your Apple devices — Download keeps it here.
             </span>
           )}
         </div>

         <div className="space-y-2 border-t border-border pt-5">
           <Label htmlFor="sg-answer">Paste the answer back</Label>
           <Textarea
             id="sg-answer"
             rows={5}
             value={pasteBack}
             onChange={(e) => {
               setPasteBack(e.target.value);
               setSavedNote(false);
             }}
             placeholder="Paste the reply from your AI here to save it or turn it into tasks."
           />
           <div className="flex flex-wrap items-center gap-2">
             <Button
               variant="outline"
               size="sm"
               className="h-7 px-2 text-xs"
               onClick={saveNote}
               disabled={!pasteBack.trim() || savedNote}
             >
               {savedNote ? <Check className="mr-1 h-3.5 w-3.5" /> : <StickyNote className="mr-1 h-3.5 w-3.5" />}
               {savedNote ? "Saved" : "Save as note"}
             </Button>
             <ExtractTasksButton text={pasteBack} label="Turn into tasks" />
             <Button
               variant="outline"
               size="sm"
               className="h-7 px-2 text-xs"
               onClick={suggestFacts}
               disabled={!pasteBack.trim()}
             >
               <Sparkles className="mr-1 h-3.5 w-3.5" /> Suggest facts from this
             </Button>
           </div>
         </div>

         <div className="space-y-2 border-t border-border pt-5">
           <p className="text-sm font-medium">Recent hand-offs</p>
           {receipts.length === 0 ? (
             <p className="text-sm text-muted-foreground">Nothing handed off yet.</p>
           ) : (
             <Card>
               <CardContent className="divide-y divide-border p-0">
                 {receipts.map((r) => (
                   <div key={r.id} className="flex items-center justify-between px-3 py-2 text-sm">
                     <span className="capitalize">{r.target}</span>
                     <span className="text-xs text-muted-foreground">
                       {r.wordCount} words · {r.factCount} fact{r.factCount === 1 ? "" : "s"} ·{" "}
                       {new Date(r.createdAt).toLocaleString()}
                     </span>
                   </div>
                 ))}
               </CardContent>
             </Card>
           )}
         </div>
       </div>
     );
   }
   ```

8. [ ] Gates. `nav.test.ts` (registered href has a page; page dir is registered) and `wizard.test.ts` (MANUAL covers every everyday tool; system prompt lists every label) both stay green because the page, nav item, and manual entry all exist:

   ```bash
   npm run lint && npm run test:unit && env -u NODE_ENV npm run build && npm run test:e2e
   ```
   Expected: `nav registry` and `wizard grounding` suites green; the app builds with the new route. (E2e for the new page comes in Task 10.)

9. [ ] Commit:

   ```bash
   git commit -am "feat(smart-guide): composer page, kill-switch screen, nav + manual registration"
   ```

---

## Task 9 — Vault lock toggle in MemoryManager

**Files**
- Modify: `cockpit/src/components/memory/MemoryManager.tsx`
- Modify: `cockpit/src/app/tools/memory/page.tsx`

**Interfaces**
- Consumes: existing `patch(id, data)` helper in MemoryManager (`PATCH /api/memory/[id]`, extended in Task 5 to accept `neverShare`).
- Produces: `Fact.neverShare` on the client DTO; a per-active-fact lock toggle.

**Steps**

1. [ ] Thread `neverShare` through the server DTO in `src/app/tools/memory/page.tsx`. Add `neverShare` to the mapped `facts`:

   ```ts
   const facts = rows.map((f) => ({
     id: f.id,
     key: f.key,
     value: f.value,
     source: f.source,
     status: f.status,
     pinned: f.pinned,
     category: f.category,
     projectId: f.projectId,
     projectName: f.project?.name ?? null,
     indexed: Boolean(f.embedding),
     neverShare: f.neverShare,
     mergedIntoId: f.mergedIntoId,
     mergedIntoValue: f.mergedInto?.value ?? null,
   }));
   ```

2. [ ] Extend the `Fact` type in `MemoryManager.tsx` — add `neverShare: boolean;`:

   ```ts
   export type Fact = {
     id: string;
     key: string | null;
     value: string;
     source: string;
     status: string;
     pinned: boolean;
     category: string | null;
     projectId: string | null;
     projectName: string | null;
     indexed: boolean;
     neverShare: boolean;
     mergedIntoId: string | null;
     mergedIntoValue: string | null;
   };
   ```

3. [ ] Import the lock icons — add `Lock` and `Unlock` to the existing lucide import block in `MemoryManager.tsx` (which already imports `Pin, Trash2, Check, …`).

4. [ ] Add the lock toggle to the **active fact** card. In the active-fact `<CardContent>` action row, insert a lock button immediately before the existing Pin button (`aria-label="Pin fact"`):

   ```tsx
   <Button
     variant="ghost"
     size="icon"
     className={"h-7 w-7 " + (f.neverShare ? "text-primary" : "")}
     aria-label={f.neverShare ? "Unlock fact (allow sharing)" : "Lock fact (never share)"}
     title={f.neverShare ? "Locked — never shared to Smart Guide" : "Lock so this fact is never shared"}
     onClick={() => patch(f.id, { neverShare: !f.neverShare })}
   >
     {f.neverShare ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
   </Button>
   ```

   `patch` already POSTs `PATCH /api/memory/${id}` with the body and `router.refresh()`; Task 5 made the route accept `neverShare`.

5. [ ] Gates:

   ```bash
   npm run lint && npm run test:unit && env -u NODE_ENV npm run build && npm run test:e2e
   ```
   Expected: build clean (new required `neverShare` field is supplied by the page mapping); existing `memory-loop.spec.ts` unaffected (it doesn't assert the lock button).

6. [ ] Commit:

   ```bash
   git commit -am "feat(memory): per-fact vault lock toggle in Memory"
   ```

---

## Task 10 — Route-mocked e2e spec + final gate sweep

**Files**
- Create: `cockpit/e2e/smart-guide.spec.ts`

**Interfaces**
- Consumes (all `page.route`-mocked, no real Ollama, no real DB dependence): `GET /api/settings`, `GET /api/memory`, `POST /api/smart-guide/bundle`, `POST /api/smart-guide/receipt`, `GET /api/smart-guide/receipt`, `POST /api/ideas`.

**Steps**

1. [ ] Write `e2e/smart-guide.spec.ts`, following the `page.route` mock conventions in `refine-tool.spec.ts` and `tool-hints.spec.ts`:

   ```ts
   import { test, expect, type Page } from "@playwright/test";

   // Route-mocked (model- and DB-independent): the enable gate is read from
   // GET /api/settings and the fact picker from GET /api/memory, both stubbed here.
   const MOCK_BUNDLE = "## Role\nYou are a careful expert assistant.\n\n## Task\nRewrite this note.\n\n## Output\nOne clear answer.\n";

   async function mockSettings(page: Page, enabled: boolean) {
     await page.route("**/api/settings", (route) => {
       if (route.request().method() !== "GET") return route.fallback();
       return route.fulfill({ json: { config: {}, health: {}, hasOwuiKey: false, smartGuideEnabled: enabled } });
     });
   }

   async function mockFacts(page: Page) {
     await page.route("**/api/memory", (route) => {
       if (route.request().method() !== "GET") return route.fallback();
       return route.fulfill({
         json: {
           facts: [
             { id: "f-open", key: null, value: "Runs a small bakery", status: "active", neverShare: false },
             { id: "f-lock", key: null, value: "Home address on file", status: "active", neverShare: true },
           ],
         },
       });
     });
   }

   test.describe("Smart Guide composer", () => {
     test("shows the enable screen when the flag is off", async ({ page }) => {
       await mockSettings(page, false);
       await page.goto("/tools/smart-guide");
       await expect(page.getByRole("button", { name: /turn on smart guide/i })).toBeVisible();
       await expect(page.getByText(/what leaves your machine/i)).toBeVisible();
     });

     test("picker renders facts with the locked one disabled", async ({ page }) => {
       await mockSettings(page, true);
       await mockFacts(page);
       await page.goto("/tools/smart-guide");

       await expect(page.getByRole("heading", { name: "Smart Guide" })).toBeVisible();
       await expect(page.getByRole("checkbox", { name: /Runs a small bakery/i })).toBeEnabled();
       await expect(page.getByRole("checkbox", { name: /Home address on file/i })).toBeDisabled();
       await expect(page.getByText("Locked")).toBeVisible();
     });

     test("preview calls the bundle endpoint", async ({ page }) => {
       await mockSettings(page, true);
       await mockFacts(page);
       let hit = false;
       await page.route("**/api/smart-guide/bundle", (route) => {
         hit = true;
         return route.fulfill({ json: { bundle: MOCK_BUNDLE, includedFactCount: 1, sensitiveSpans: [] } });
       });
       await page.goto("/tools/smart-guide");
       await page.getByLabel("What do you need help with?").fill("Rewrite this note.");
       await expect.poll(() => hit).toBe(true);
       await expect(page.getByText(/One clear answer/)).toBeVisible();
     });

     test("Copy writes a receipt with the correct body", async ({ page, context }) => {
       await context.grantPermissions(["clipboard-read", "clipboard-write"]);
       await mockSettings(page, true);
       await mockFacts(page);
       await page.route("**/api/smart-guide/bundle", (route) =>
         route.fulfill({ json: { bundle: MOCK_BUNDLE, includedFactCount: 1, sensitiveSpans: [] } }),
       );
       await page.route("**/api/smart-guide/receipt", (route) => {
         if (route.request().method() === "GET") return route.fulfill({ json: { receipts: [] } });
         const body = route.request().postDataJSON() as { target: string; wordCount: number; factCount: number };
         expect(body.target).toBe("clipboard");
         expect(Number.isInteger(body.wordCount)).toBe(true);
         expect(body.wordCount).toBeGreaterThan(0);
         expect(body.factCount).toBe(1);
         return route.fulfill({ json: { receipt: { id: "r1", createdAt: new Date().toISOString(), ...body } } });
       });

       await page.goto("/tools/smart-guide");
       await page.getByLabel("What do you need help with?").fill("Rewrite this note.");
       await expect(page.getByText(/One clear answer/)).toBeVisible();
       await page.getByRole("button", { name: /^copy$/i }).click();
       await expect(page.getByText("clipboard")).toBeVisible(); // receipt appears in Recent hand-offs
     });

     test("paste-back Save as note posts frontierDerived:true", async ({ page }) => {
       await mockSettings(page, true);
       await mockFacts(page);
       let ideaBody: { frontierDerived?: boolean } | null = null;
       await page.route("**/api/ideas", (route) => {
         ideaBody = route.request().postDataJSON() as { frontierDerived?: boolean };
         return route.fulfill({ json: { idea: { id: "i1" } } });
       });

       await page.goto("/tools/smart-guide");
       await page.getByLabel("Paste the answer back").fill("Here is the rewritten note.");
       await page.getByRole("button", { name: "Save as note" }).click();
       await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
       expect(ideaBody?.frontierDerived).toBe(true);
     });
   });
   ```

2. [ ] Run the full gate sweep from `cockpit/`:

   ```bash
   npm run lint && npm run test:unit && env -u NODE_ENV npm run build && npm run test:e2e
   ```
   Expected: all four green, including the new `Smart Guide composer` spec.

3. [ ] Commit:

   ```bash
   git commit -am "test(smart-guide): route-mocked e2e for enable gate, vault picker, preview, receipt, provenance"
   ```

---

## Follow-ups (explicitly out of scope for v1)

- **Result-bar entry** — the "Ask a bigger AI" button on `ResultSaveActions` is deferred; v1 entry is page-only (nav + ⌘K). Add it once the composer proves out.
- **Optional Composer interview** — the Frontier Brief interview (`lib/refine.ts` lens) is deferred per the master plan.
- **Open WebUI fact-sync vault filter** — there is no fact-sync-to-OWUI surface today (OWUI sync is prompt-only), so the vault's only live enforcement point in v1 is the bundle endpoint; extend the filter if/when a fact-sync surface ships.

### Critical Files for Implementation
- /Users/ozzy-mac/Projects/haven-desk/cockpit/prisma/schema.prisma
- /Users/ozzy-mac/Projects/haven-desk/cockpit/src/lib/smartGuide.ts
- /Users/ozzy-mac/Projects/haven-desk/cockpit/src/app/api/smart-guide/bundle/route.ts
- /Users/ozzy-mac/Projects/haven-desk/cockpit/src/components/smart-guide/SmartGuideComposer.tsx
- /Users/ozzy-mac/Projects/haven-desk/cockpit/src/components/memory/MemoryManager.tsx
