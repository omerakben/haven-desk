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
