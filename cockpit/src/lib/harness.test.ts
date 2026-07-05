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
      expect(d.sources.length, d.id).toBeGreaterThanOrEqual(1);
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
      for (const s of [d.title, ...d.signals]) {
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
    // Adversarial-review regression: an earlier signal set let this class of
    // text hit 6/6 core via single common words (capability, policy,
    // validated, summarize, version control).
    const generic =
      "Our mobile app lets users summarize their notes. The subscription is " +
      "validated at checkout per our refund policy, and releases follow " +
      "version control best practices across the team.";
    const r = reviewHarness(generic);
    expect(r.ok).toBe(false);
    expect(r.summary.coreCovered).toBe(0);
  });

  it("matches realistic harness phrasing the earlier signal set missed", () => {
    const r = reviewHarness(
      "The agent stops after 50 steps, and every change runs its unit tests before merge."
    );
    const byId = Object.fromEntries(r.checks.map((c) => [c.id, c]));
    expect(byId["stopping-and-budgets"].covered).toBe(true);
    expect(byId["verification-loops"].covered).toBe(true);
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
