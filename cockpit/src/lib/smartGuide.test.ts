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
