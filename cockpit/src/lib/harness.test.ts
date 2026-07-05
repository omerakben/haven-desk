import { describe, expect, it } from "vitest";

import {
  HARNESS_DIMENSIONS,
  HARNESS_SOURCES,
  buildHarnessSystemPrompt,
  reviewHarness,
  signalToRegex,
} from "./harness";

// A minimal spec that covers every dimension by heading alone — the shape the
// drafting prompt produces, so this fixture is the "pass by construction"
// contract between buildHarnessSystemPrompt and reviewHarness.
const FULL = [
  "# Support triage agent — harness design",
  "",
  "## System overview",
  "A nightly triage agent.",
  "",
  ...HARNESS_DIMENSIONS.map((d) => `## ${d.title}\n- Decided.`),
].join("\n");

describe("harness registry", () => {
  it("has unique ids and titles", () => {
    const ids = HARNESS_DIMENSIONS.map((d) => d.id);
    const titles = HARNESS_DIMENSIONS.map((d) => d.title);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("every dimension is fully authored (blurb, questions, signals, sources)", () => {
    for (const d of HARNESS_DIMENSIONS) {
      expect(d.blurb.length, d.id).toBeGreaterThan(20);
      expect(d.questions.length, d.id).toBeGreaterThanOrEqual(2);
      expect(d.signals.length, d.id).toBeGreaterThanOrEqual(3);
      expect(d.weakSignals.length, d.id).toBeGreaterThanOrEqual(2);
      expect(d.sources.length, d.id).toBeGreaterThanOrEqual(1);
    }
  });

  it("no signal appears in both tiers of the same dimension", () => {
    for (const d of HARNESS_DIMENSIONS) {
      const strong = new Set(d.signals);
      for (const w of d.weakSignals) {
        expect(strong.has(w), `${d.id}: ${w} is both strong and weak`).toBe(false);
      }
    }
  });

  it("every cited source id resolves to the source registry, and all four sources are used", () => {
    const known = new Set(HARNESS_SOURCES.map((s) => s.id));
    const used = new Set<string>();
    for (const d of HARNESS_DIMENSIONS) {
      for (const s of d.sources) {
        expect(known.has(s), `${d.id} cites unknown source ${s}`).toBe(true);
        used.add(s);
      }
    }
    expect(used.size).toBe(HARNESS_SOURCES.length);
  });

  it("source registry entries carry publisher + https url", () => {
    for (const s of HARNESS_SOURCES) {
      expect(s.publisher.length).toBeGreaterThan(2);
      expect(s.url).toMatch(/^https:\/\//);
    }
  });

  it("has no dead signals: every signal and title matches text containing its own literal", () => {
    // Tripwire for future signals that can never fire (e.g. a leading non-word
    // char would break the \b prefix in signalToRegex).
    for (const d of HARNESS_DIMENSIONS) {
      for (const s of [d.title, ...d.signals, ...d.weakSignals]) {
        const literal = s.endsWith("*") ? s.slice(0, -1) + "x" : s;
        expect(signalToRegex(s).test(`design doc: ${literal} matters here`), `dead signal ${s} (${d.id})`).toBe(
          true
        );
      }
    }
  });

  it("pins the core gate set so widening/narrowing it is a conscious decision", () => {
    const core = HARNESS_DIMENSIONS.filter((d) => d.core).map((d) => d.id);
    expect(core).toEqual([
      "context-management",
      "state-and-resumability",
      "tool-surface",
      "verification-loops",
      "guardrails-and-human-gates",
      "stopping-and-budgets",
    ]);
  });
});

describe("signalToRegex", () => {
  it("matches whole phrases on word boundaries", () => {
    expect(signalToRegex("budget").test("the token budget is 50k")).toBe(true);
    expect(signalToRegex("cap").test("capability")).toBe(false);
  });

  it("supports trailing-* prefix wildcards", () => {
    expect(signalToRegex("compact*").test("we compact the window")).toBe(true);
    expect(signalToRegex("compact*").test("compaction runs at 80%")).toBe(true);
    expect(signalToRegex("compact*").test("a subcompactor")).toBe(false);
  });

  it("is case-insensitive", () => {
    expect(signalToRegex("context window").test("The Context Window fills up")).toBe(true);
  });
});

describe("reviewHarness", () => {
  it("passes a spec that covers every dimension", () => {
    const r = reviewHarness(FULL);
    expect(r.ok).toBe(true);
    expect(r.summary.covered).toBe(r.summary.total);
    expect(r.summary.errors).toBe(0);
    expect(r.issues).toEqual([]);
  });

  it("empty input misses everything: every core gap is an ERROR, the rest WARNs", () => {
    const r = reviewHarness("");
    expect(r.ok).toBe(false);
    expect(r.summary.covered).toBe(0);
    expect(r.summary.errors).toBe(r.summary.core);
    expect(r.summary.warnings).toBe(r.summary.total - r.summary.core);
  });

  it("a missing core dimension blocks the gate with an ERROR naming it", () => {
    const withoutStopping = FULL.replace("## Stopping conditions & budgets\n- Decided.", "");
    const r = reviewHarness(withoutStopping);
    expect(r.ok).toBe(false);
    expect(
      r.issues.some((i) => i.severity === "ERROR" && i.id === "stopping-and-budgets")
    ).toBe(true);
  });

  it("a missing non-core dimension is a WARN and the gate still passes", () => {
    const withoutObservability = FULL.replace("## Observability\n- Decided.", "");
    const r = reviewHarness(withoutObservability);
    expect(r.ok).toBe(true);
    expect(r.issues.some((i) => i.severity === "WARN" && i.id === "observability")).toBe(true);
  });

  it("covers a dimension via keyword signals when the doc doesn't use our headings", () => {
    const external =
      "We run compaction when the window fills, checkpoint progress to a state file, " +
      "and every change runs the test suite in a sandbox with an allow-list.";
    const r = reviewHarness(external);
    const byId = Object.fromEntries(r.checks.map((c) => [c.id, c]));
    expect(byId["context-management"].covered).toBe(true);
    expect(byId["state-and-resumability"].covered).toBe(true);
    expect(byId["verification-loops"].covered).toBe(true);
    expect(byId["sandboxing-and-isolation"].covered).toBe(true);
    expect(byId["observability"].covered).toBe(false);
  });

  it("generic business prose with zero harness content cannot pass the core gate", () => {
    // Adversarial-review regression, round 2 (tiered signals): one common
    // English word per dimension is a mention, not a design — it must not
    // cover a core dimension. Each fixture below scored 5-6/6 core under the
    // flat signal set via exactly one generic word per dimension.
    const fixtures = [
      // capability, policy, validated, summarize, version control
      "Our mobile app lets users summarize their notes. The subscription is " +
        "validated at checkout per our refund policy, and releases follow " +
        "version control best practices across the team.",
      // compact, resume, shell, verification, approval, budget
      "Our compact pricing page lets customers resume a paused subscription " +
        "after email verification. Manager approval is required for refunds " +
        "over budget, and the mobile shell caches product images.",
      // bash+repo hit tool-surface and retries+timeout hit stopping, but the
      // other four core dimensions each have at most one weak mention
      "Deploy runbook: the release is driven by a bash script in the repo. It " +
        "retries the upload on timeout and resumes interrupted transfers. " +
        "Production deploys require manager approval in the pipeline. We " +
        "stopped doing Friday releases after the Q3 incident. The database " +
        "compaction job runs weekly, and the badge system is still in " +
        "verification with IT. Stay within the infra budget.",
      // offloaded, resumed, budget approval, shell, badge verification
      "Quarterly update: we offloaded onboarding to the new team. Hiring " +
        "resumed after budget approval, the shell of the new office is up, " +
        "and access-badge verification rolls out next month.",
    ];
    for (const generic of fixtures) {
      const r = reviewHarness(generic);
      expect(r.ok, generic.slice(0, 40)).toBe(false);
    }
  });

  it("a single weak signal is a mention, not coverage; two distinct weak signals cover", () => {
    const one = reviewHarness("stay within the budget");
    const stopping = one.checks.find((c) => c.id === "stopping-and-budgets")!;
    expect(stopping.covered).toBe(false);
    expect(stopping.hits).toContain("budget*"); // still recorded as evidence

    const two = reviewHarness("the run has a token budget and retries transient failures");
    const byId = Object.fromEntries(two.checks.map((c) => [c.id, c]));
    expect(byId["stopping-and-budgets"].covered).toBe(true);
  });

  it("matches realistic harness phrasing the earlier signal set missed", () => {
    // Each excerpt is natural engineer phrasing that plainly discusses a core
    // dimension; the adversarial review found them all scoring zero hits.
    const cases: [string, string][] = [
      [
        "stopping-and-budgets",
        "The agent stops after 50 steps, and every change runs its unit tests before merge.",
      ],
      [
        "verification-loops",
        "Every unit of work is validated against the JSON schema; validation failures are fed straight back to the agent so it can fix its output and re-submit.",
      ],
      [
        "context-management",
        "Older turns are folded into a rolling summary, and oversized tool results are truncated to their first 2,000 characters.",
      ],
      [
        "tool-surface",
        "The agent can run commands in a terminal, edit any file in the workspace, and drive a headless Chrome.",
      ],
      [
        "guardrails-and-human-gates",
        "Destructive actions pause and ask the user to confirm first; the deny-list of commands is enforced in code rather than in the prompt.",
      ],
      [
        "stopping-and-budgets",
        "The loop exits when the acceptance criteria are met or after 20 iterations, whichever comes first.",
      ],
    ];
    for (const [id, text] of cases) {
      const r = reviewHarness(text);
      const check = r.checks.find((c) => c.id === id)!;
      expect(check.covered, `${id}: ${text.slice(0, 50)}`).toBe(true);
    }
  });

  it("covers all six core dimensions on a terse but complete design in natural phrasing", () => {
    // The hostile-review composite: substantive decisions for every core
    // dimension, none phrased in the registry's own headings.
    const r = reviewHarness(
      "The agent trims old conversation turns and prunes tool results to keep the prompt " +
        "small. Progress is journaled to disk so a crashed run can pick up where it left " +
        "off. It acts through a terminal and can edit files in the repo working copy. " +
        "After each change it runs the build and reads compiler errors to check its own " +
        "work. Destructive commands need explicit human confirmation, enforced in code " +
        "rather than in the prompt. The loop exits after 20 turns, tool calls are capped " +
        "at 100 per run, and repeated failures abort the run."
    );
    expect(r.summary.coreCovered).toBe(r.summary.core);
    expect(r.ok).toBe(true);
  });

  it("bare headings with empty sections do not count as coverage", () => {
    const skeleton = HARNESS_DIMENSIONS.map((d) => `## ${d.title}`).join("\n\n");
    const r = reviewHarness(skeleton);
    expect(r.summary.covered).toBe(0);
    expect(r.ok).toBe(false);

    // ...but an h3 sub-heading inside a section is content, not a terminator.
    const withSub = "## Context management\n### Inputs\n- The ticket text only.";
    const sub = reviewHarness(withSub);
    expect(sub.checks.find((c) => c.id === "context-management")!.covered).toBe(true);
  });

  it("common-word lookalikes don't hit prefix wildcards ('reports' is not a repo)", () => {
    const r = reviewHarness(
      "Admins can download usage reports from the Google Workspace console."
    );
    expect(r.checks.find((c) => c.id === "tool-surface")!.covered).toBe(false);
  });

  it("a heading inside a code fence is sample text, not a section", () => {
    const fenced =
      "Example template:\n```\n## Durable state & resumability\n- fill this in\n```\nNothing decided yet.";
    const r = reviewHarness(fenced);
    expect(r.checks.find((c) => c.id === "state-and-resumability")!.covered).toBe(false);
  });

  it("counts Open question: bullets so a structurally-complete draft reads honestly", () => {
    expect(reviewHarness(FULL).summary.openQuestions).toBe(0);
    const undecided =
      FULL +
      "\n- Open question: what is the token budget?\n- Open question: who approves sends?";
    expect(reviewHarness(undecided).summary.openQuestions).toBe(2);
  });

  it("records which signals matched as evidence", () => {
    const r = reviewHarness("we compact the context window aggressively");
    const ctx = r.checks.find((c) => c.id === "context-management")!;
    expect(ctx.hits).toContain("context window");
    expect(ctx.hits).toContain("compact*");
  });
});

describe("buildHarnessSystemPrompt", () => {
  it("enumerates every dimension title as a section heading (the review contract)", () => {
    const p = buildHarnessSystemPrompt();
    for (const d of HARNESS_DIMENSIONS) {
      expect(p, `${d.title} missing from prompt`).toContain(`## ${d.title}`);
    }
  });

  it("locks the output contract and forbids invention", () => {
    const p = buildHarnessSystemPrompt();
    expect(p).toMatch(/ONLY the markdown/i);
    expect(p).toMatch(/do NOT invent/i);
    expect(p).toContain("Open question:");
  });

  it("a draft following the prompt's structure passes the review by construction", () => {
    expect(reviewHarness(FULL).ok).toBe(true);
  });
});
