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

export type SensitiveKind = "email" | "phone" | "card" | "ssn" | "locked-fact";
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
  return dedupeSpans(raw);
}

/** Earliest start first; at a tie the longer span wins (card > phone); overlaps dropped. */
export function dedupeSpans(raw: SensitiveSpan[]): SensitiveSpan[] {
  const sorted = [...raw].sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const out: SensitiveSpan[] = [];
  let lastEnd = -1;
  for (const s of sorted) {
    if (s.start >= lastEnd) {
      out.push(s);
      lastEnd = s.end;
    }
  }
  return out;
}

// ── Locked-fact overlap ─────────────────────────────────────────────────────
// Local drafts are memory-injected and the local injection path is
// deliberately vault-blind, so a neverShare fact's content can be woven
// verbatim into an Email Writer / Template result and carried into the
// composer by "Ask a bigger AI" — app-initiated, not user-typed, so the
// free-text disclaimer doesn't cover it. This deterministic check flags
// task-text substrings that match a locked fact's value so the laundering
// path becomes a reviewed one. Best-effort by design (a paraphrase escapes
// it); labeled as a prompt to review, never a guarantee.

const MIN_LOCKED_OVERLAP = 12; // normalized chars; below this it's noise ("yes", a name)

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function findLockedOverlaps(text: string, lockedValues: string[]): SensitiveSpan[] {
  const raw: SensitiveSpan[] = [];
  for (const value of lockedValues) {
    const tokens = value.trim().split(/\s+/).filter(Boolean);
    if (tokens.join(" ").length < MIN_LOCKED_OVERLAP) continue;
    // Whitespace-tolerant, case-insensitive literal match — offsets stay
    // valid against the RAW text (no normalization of the haystack).
    const re = new RegExp(tokens.map(escapeRegExp).join("\\s+"), "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      raw.push({ start: m.index, end: m.index + m[0].length, kind: "locked-fact" });
    }
  }
  return dedupeSpans(raw);
}

export function countWords(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}
