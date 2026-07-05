// Harness Builder's grounding: a cited, in-code registry of agent-harness
// engineering dimensions distilled from published practice (OpenAI's harness
// engineering post, Anthropic's harness-design-for-long-running-apps,
// LangChain's anatomy-of-an-agent-harness + custom-harness guides), plus a
// deterministic coverage review over a harness design doc.
//
// The registry is the single source of truth for BOTH sides of the tool: the
// drafting prompt enumerates exactly these dimensions as section headings (so
// the local model tailors the playbook instead of inventing one — the Help
// Wizard anti-hallucination pattern), and reviewHarness() gates on the same
// list. ERROR = a core dimension is absent (gate), WARN = advisory gap.

export type HarnessSourceId =
  | "openai-harness-engineering"
  | "anthropic-harness-design"
  | "langchain-anatomy"
  | "langchain-custom-harness";

export type HarnessSource = {
  id: HarnessSourceId;
  publisher: string;
  title: string;
  url: string;
};

export const HARNESS_SOURCES: HarnessSource[] = [
  {
    id: "openai-harness-engineering",
    publisher: "OpenAI",
    title: "Harness engineering: leveraging Codex in an agent-first world",
    url: "https://openai.com/index/harness-engineering/",
  },
  {
    id: "anthropic-harness-design",
    publisher: "Anthropic",
    title: "Harness design for long-running application development",
    url: "https://www.anthropic.com/engineering/harness-design-long-running-apps",
  },
  {
    id: "langchain-anatomy",
    publisher: "LangChain",
    title: "The anatomy of an agent harness",
    url: "https://www.langchain.com/blog/the-anatomy-of-an-agent-harness",
  },
  {
    id: "langchain-custom-harness",
    publisher: "LangChain",
    title: "How to build a custom agent harness",
    url: "https://www.langchain.com/blog/how-to-build-a-custom-agent-harness",
  },
];

export type HarnessDimension = {
  id: string;
  /** Exact section heading the drafted spec uses (and the review matches on). */
  title: string;
  /** Core dimensions gate the review: missing one is an ERROR, not a WARN. */
  core: boolean;
  blurb: string;
  /** The design questions a builder should answer for this dimension. */
  questions: string[];
  /**
   * Lowercase coverage signals for reviewing designs that don't use our
   * headings. A trailing `*` is a prefix wildcard ("compact*" matches
   * compaction/compacting); everything else matches on word boundaries.
   */
  signals: string[];
  sources: HarnessSourceId[];
};

export const HARNESS_DIMENSIONS: HarnessDimension[] = [
  {
    id: "context-management",
    title: "Context management",
    core: true,
    blurb:
      "Treat the context window as a scarce, degradable resource: decide what enters, what gets offloaded or summarized, and when to reset with a handoff.",
    questions: [
      "What is the minimal context an agent needs at the start of a run?",
      "What gets offloaded to files vs summarized vs kept verbatim?",
      "When do you compact in place vs reset the window entirely?",
    ],
    signals: [
      "context window",
      "compact*",
      "context rot",
      "progressive disclosure",
      "context budget",
      "context engineering",
      "summarization",
      "offload*",
    ],
    sources: [
      "openai-harness-engineering",
      "anthropic-harness-design",
      "langchain-anatomy",
      "langchain-custom-harness",
    ],
  },
  {
    id: "state-and-resumability",
    title: "Durable state & resumability",
    core: true,
    blurb:
      "Work must survive the death of any single context window — externalize state to files, git, and handoff artifacts so a fresh agent picks up cleanly.",
    questions: [
      "Where does canonical state live outside the model (files, git, DB, plan docs)?",
      "What must a handoff artifact contain for a cold agent to resume?",
      "How are rollback and branching supported?",
    ],
    signals: [
      "handoff",
      "hand-off",
      "resum*",
      "checkpoint*",
      "durable state",
      "state file",
      "worktree*",
      "git branch*",
    ],
    sources: [
      "openai-harness-engineering",
      "anthropic-harness-design",
      "langchain-anatomy",
      "langchain-custom-harness",
    ],
  },
  {
    id: "knowledge-and-memory",
    title: "Knowledge & memory",
    core: false,
    blurb:
      "Make what agents need to know legible and versioned — AGENTS.md-style memory files injected at start, docs as the system of record, learnings written back.",
    questions: [
      "What knowledge is tribal or external that agents need in the repo?",
      "How do agents learn where to look, rather than being handed everything?",
      "How do learnings from runs get written back, and how is staleness repaired?",
    ],
    signals: [
      "agents.md",
      "claude.md",
      "memory",
      "system of record",
      "knowledge base",
      "documentation",
    ],
    sources: ["openai-harness-engineering", "langchain-anatomy", "langchain-custom-harness"],
  },
  {
    id: "tool-surface",
    title: "Tool surface & environment",
    core: true,
    blurb:
      "Design the actuators deliberately: general-purpose action (shell, code execution, filesystem, browser) plus well-written tool descriptions — when an agent fails, ask which capability was missing.",
    questions: [
      "Can the agent act generally (shell, code) or only through fixed tools?",
      "Can it boot and exercise the real application?",
      "Are tool descriptions and lifecycles managed deliberately?",
    ],
    signals: [
      "tool design",
      "tool description*",
      "bash",
      "shell",
      "code execution",
      "filesystem",
      "file system",
      "mcp",
      "browser automation",
    ],
    sources: [
      "openai-harness-engineering",
      "anthropic-harness-design",
      "langchain-anatomy",
      "langchain-custom-harness",
    ],
  },
  {
    id: "sandboxing-and-isolation",
    title: "Sandboxing & isolation",
    core: false,
    blurb:
      "Contain the blast radius: command allow-lists, network isolation, per-agent environments, ephemeral infrastructure — so agents can act boldly and run in parallel safely.",
    questions: [
      "What is the blast radius of the agent's worst action?",
      "How are parallel agents isolated from each other?",
      "What is allow-listed vs denied (commands, network)?",
    ],
    signals: [
      "sandbox*",
      "isolat*",
      "allow-list*",
      "allowlist*",
      "permission*",
      "container*",
      "blast radius",
    ],
    sources: ["openai-harness-engineering", "langchain-anatomy"],
  },
  {
    id: "verification-loops",
    title: "Verification & feedback loops",
    core: true,
    blurb:
      "Couple every unit of agent work to a validation signal the agent itself can read and act on — tests, lints with remediation text, logs, live-app checks.",
    questions: [
      "How does the agent know its work is correct without a human?",
      "Are error messages written for agent self-correction (remediation included)?",
      "Can the agent exercise the live system, not just static artifacts?",
    ],
    signals: [
      "feedback loop*",
      "self-verif*",
      "verification",
      "run tests",
      "unit test*",
      "integration test*",
      "test suite",
      "lint*",
      "remediation",
    ],
    sources: ["openai-harness-engineering", "anthropic-harness-design", "langchain-anatomy"],
  },
  {
    id: "evaluation-and-grading",
    title: "Evaluation & grading",
    core: false,
    blurb:
      "Encode quality judgment: concrete gradable criteria instead of vibes, hard pass/fail thresholds, weighted dimensions, and calibrated evaluators.",
    questions: [
      "What does “done” or “good” mean in gradable terms?",
      "What thresholds fail a unit of work outright?",
      "How is the evaluator calibrated against your actual preferences?",
    ],
    signals: [
      "rubric*",
      "grading",
      "graded",
      "criteria",
      "pass/fail",
      "threshold*",
      "eval*",
      "score*",
      "calibrat*",
    ],
    sources: ["openai-harness-engineering", "anthropic-harness-design"],
  },
  {
    id: "orchestration-and-roles",
    title: "Orchestration & role separation",
    core: false,
    blurb:
      "Split the doer from the judge and fan independent subtasks out to isolated-context subagents — coordinating through durable files, not shared context.",
    questions: [
      "Which roles benefit from separation — especially generator vs evaluator?",
      "Which subtasks are independent enough for isolated-context subagents?",
      "How do agents communicate: files, handoff docs, reviews?",
    ],
    signals: [
      "subagent*",
      "sub-agent*",
      "multi-agent",
      "orchestrat*",
      "planner",
      "evaluator",
      "generator",
      "role separation",
    ],
    sources: [
      "openai-harness-engineering",
      "anthropic-harness-design",
      "langchain-anatomy",
      "langchain-custom-harness",
    ],
  },
  {
    id: "planning-and-decomposition",
    title: "Planning & decomposition",
    core: false,
    blurb:
      "Expand terse intent into a spec, break long-horizon work into one-feature sprints or todos, and agree what “done” means before implementation starts.",
    questions: [
      "What turns a terse goal into a full spec?",
      "What is the unit of work (sprint, feature, todo), and how is done-ness agreed up front?",
      "Where does the plan live, and how is the agent kept anchored to it?",
    ],
    signals: [
      "plan file*",
      "planning",
      "execution plan*",
      "decompos*",
      "sprint*",
      "todo*",
      "milestone*",
      "acceptance criteria",
    ],
    sources: [
      "openai-harness-engineering",
      "anthropic-harness-design",
      "langchain-anatomy",
      "langchain-custom-harness",
    ],
  },
  {
    id: "guardrails-and-human-gates",
    title: "Guardrails & human gates",
    core: true,
    blurb:
      "Anything that must never be skipped belongs in deterministic code — hooks, linters, structural tests, policy checks — with human approval gates on consequential actions.",
    questions: [
      "What lives in a prompt today that must never be skipped?",
      "Which invariants can be enforced mechanically (linters, structural tests, middleware)?",
      "Which actions require human approval, and what is the autonomy ramp?",
    ],
    signals: [
      "guardrail*",
      "hook*",
      "middleware",
      "human-in-the-loop",
      "human in the loop",
      "approval*",
      "policy check*",
      "policy enforcement",
      "deterministic",
    ],
    sources: ["openai-harness-engineering", "langchain-anatomy", "langchain-custom-harness"],
  },
  {
    id: "stopping-and-budgets",
    title: "Stopping conditions & budgets",
    core: true,
    blurb:
      "Govern when the loop stops, keeps going, or gets cut off: completion vs premature exit, iteration budgets, token and call caps, retry policies for transient failures.",
    questions: [
      "What signals legitimate completion vs a premature exit?",
      "What are the iteration, cost, and call budgets — and what happens at the cap?",
      "How are transient failures distinguished from real ones (retry vs fail)?",
    ],
    signals: [
      "stop*",
      "terminat*",
      "budget*",
      "call limit*",
      "token limit*",
      "max iterations",
      "retry*",
      "retries",
      "backoff",
      "timeout*",
    ],
    sources: ["anthropic-harness-design", "langchain-anatomy", "langchain-custom-harness"],
  },
  {
    id: "observability",
    title: "Observability",
    core: false,
    blurb:
      "Give agents and operators eyes: logs, metrics, and traces the agent can query in its own environment, plus audit trails and recorded evidence for humans.",
    questions: [
      "What telemetry can the agent itself query while working?",
      "What do humans see of agent activity — audit trail, streams, evidence?",
      "Is observability available in the agent's isolated environment, not just production?",
    ],
    signals: [
      "observability",
      "telemetry",
      "logging",
      "logs",
      "log file*",
      "metric*",
      "trace*",
      "tracing",
      "audit*",
    ],
    sources: [
      "openai-harness-engineering",
      "anthropic-harness-design",
      "langchain-anatomy",
      "langchain-custom-harness",
    ],
  },
  {
    id: "model-fit-and-prompts",
    title: "Model fit & prompt surface",
    core: false,
    blurb:
      "A harness encodes assumptions about what the model can't do — start minimal, treat prompt wording as a tuned parameter, and re-test the scaffolding on every new model.",
    questions: [
      "Which harness components exist only to patch a current model weakness?",
      "When a new model ships, what gets stress-tested for removal?",
      "Which phrases in your prompts steer behavior in unintended ways?",
    ],
    signals: [
      "system prompt*",
      "prompt wording",
      "few-shot",
      "fewshot",
      "model selection",
      "model swap*",
      "model upgrade*",
      "new model",
      "scaffolding",
      "temperature",
    ],
    sources: ["anthropic-harness-design", "langchain-anatomy", "langchain-custom-harness"],
  },
];

// ── Deterministic coverage review ────────────────────────────────────────────

export type HarnessSeverity = "ERROR" | "WARN";
export type HarnessCheck = {
  id: string;
  title: string;
  core: boolean;
  covered: boolean;
  /** Which signals (or the title itself) matched — shown as evidence. */
  hits: string[];
};
export type HarnessIssue = { severity: HarnessSeverity; id: string; message: string };
export type HarnessReviewResult = {
  checks: HarnessCheck[];
  issues: HarnessIssue[];
  summary: {
    covered: number;
    total: number;
    core: number;
    coreCovered: number;
    errors: number;
    warnings: number;
  };
  ok: boolean;
};

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `foo*` = word-boundary prefix match; anything else matches as a whole phrase. */
export function signalToRegex(signal: string): RegExp {
  const prefix = signal.endsWith("*");
  const body = escapeRegex(prefix ? signal.slice(0, -1) : signal);
  return new RegExp(`\\b${body}${prefix ? "" : "\\b"}`, "i");
}

// Pre-compiled per-dimension matchers: reviewHarness runs on every draft and
// every "Review as-is" click, and ~113 fresh RegExp allocations per call is
// avoidable — the registry is static.
const DIMENSION_MATCHERS = HARNESS_DIMENSIONS.map((d) => ({
  title: signalToRegex(d.title),
  signals: d.signals.map((s) => ({ signal: s, regex: signalToRegex(s) })),
}));

/**
 * Coverage review of a harness design doc against the registry. Purely
 * lexical (a dimension counts as covered when its section heading or any of
 * its signals appears) — the same honest limitation as gherkinLint's
 * analyzeCoverage: it proves absence of discussion, not quality of it.
 */
export function reviewHarness(text: string): HarnessReviewResult {
  const doc = text ?? "";
  const checks: HarnessCheck[] = HARNESS_DIMENSIONS.map((d, i) => {
    const hits: string[] = [];
    const m = DIMENSION_MATCHERS[i];
    if (m.title.test(doc)) hits.push(d.title);
    for (const { signal, regex } of m.signals) {
      if (regex.test(doc)) hits.push(signal);
    }
    return { id: d.id, title: d.title, core: d.core, covered: hits.length > 0, hits };
  });

  const issues: HarnessIssue[] = checks
    .filter((c) => !c.covered)
    .map((c) => {
      const dim = HARNESS_DIMENSIONS.find((d) => d.id === c.id)!;
      return {
        severity: c.core ? ("ERROR" as const) : ("WARN" as const),
        id: c.id,
        message: `Not covered: ${c.title}. ${dim.questions[0]}`,
      };
    });

  const covered = checks.filter((c) => c.covered).length;
  const core = checks.filter((c) => c.core).length;
  const coreCovered = checks.filter((c) => c.core && c.covered).length;
  const errors = issues.filter((i) => i.severity === "ERROR").length;
  const warnings = issues.filter((i) => i.severity === "WARN").length;

  return {
    checks,
    issues,
    summary: { covered, total: checks.length, core, coreCovered, errors, warnings },
    ok: errors === 0,
  };
}

// ── Drafting prompt ──────────────────────────────────────────────────────────

/**
 * The system prompt for drafting a harness design spec. Derived from the
 * registry so the section structure is exactly what reviewHarness() gates on —
 * a draft that follows it passes by construction (the adr-writer contract),
 * and the model can't invent dimensions that aren't in the published playbook.
 */
export function buildHarnessSystemPrompt(): string {
  const sections = HARNESS_DIMENSIONS.map(
    (d) => `## ${d.title}\n<2-4 bullets answering: ${d.questions.join(" ")}>`
  ).join("\n\n");

  return `You are a senior AI-systems engineer who designs agent harnesses — the environment, tools, and feedback systems around an LLM that turn raw model intelligence into reliable autonomous work. Your playbook is distilled from published engineering practice at OpenAI, Anthropic, and LangChain.

Turn the user's description of their agentic system into a Harness Design Spec with EXACTLY this markdown structure:

# <short name for the system> — harness design

## System overview
<2-4 sentences: the mission, the model(s), the runtime, and the autonomy level, in the user's terms>

${sections}

Rules:
- Ground every section in what the user actually described; keep their vocabulary and facts.
- Where their description leaves a dimension undecided, write a bullet starting "Open question:" that asks the dimension's key question — do NOT invent decisions for them.
- Be concrete: name the real files, tools, limits, and thresholds the user implied.
- Output ONLY the markdown document — no preamble, no code fences.`;
}
