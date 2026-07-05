import { describe, expect, it } from "vitest";

import { composeFrontierBundle, countWords, findLockedOverlaps, findSensitiveSpans } from "./smartGuide";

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

describe("findLockedOverlaps", () => {
  const locked = ["the settlement ceiling is $40k", "Wifi password hunter2"];

  it("flags a verbatim locked-fact substring with raw-text offsets", () => {
    const text = "Context: the settlement ceiling is $40k, per our last call.";
    const spans = findLockedOverlaps(text, locked);
    expect(spans).toHaveLength(1);
    expect(text.slice(spans[0].start, spans[0].end)).toBe("the settlement ceiling is $40k");
    expect(spans[0].kind).toBe("locked-fact");
  });

  it("matches across case and whitespace variations", () => {
    const text = "note THE  Settlement\nceiling IS $40K stands";
    const spans = findLockedOverlaps(text, locked);
    expect(spans).toHaveLength(1);
  });

  it("flags every repeated occurrence of the same locked fact", () => {
    const value = "the settlement ceiling is $40k";
    const text = `${value}. Please remember ${value}.`;
    const spans = findLockedOverlaps(text, [value]);
    expect(spans).toHaveLength(2);
    expect(spans.map((s) => text.slice(s.start, s.end))).toEqual([value, value]);
  });

  it("skips short locked values (noise) and non-matches", () => {
    expect(findLockedOverlaps("yes it is so", ["yes", "short"])).toEqual([]);
    expect(findLockedOverlaps("nothing relevant here at all", locked)).toEqual([]);
  });

  it("treats regex metacharacters in fact values as literals", () => {
    const value = "pay exactly $1,234.56 (net)";
    const text = `Please pay exactly $1,234.56 (net) today.`;
    const spans = findLockedOverlaps(text, [value]);
    expect(spans).toHaveLength(1);
    expect(text.slice(spans[0].start, spans[0].end)).toBe(value);
  });
});
