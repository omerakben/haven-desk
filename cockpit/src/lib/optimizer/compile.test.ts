import { describe, expect, it } from "vitest";

import { compileTargetPrompt } from "@/lib/optimizer/compile";
import type { PromptEnvelope } from "@/lib/optimizer/extract";
import { getDefaultEffortId, getTargetModel } from "@/lib/optimizer/targets";

const envelope: PromptEnvelope = {
  goal: "Help a shop owner answer customer emails faster.",
  request: "Draft a concise reply to a customer asking for refund options.",
  context: "The customer bought the item last week and has the receipt.",
  expectedFormat: "Return subject line, greeting, body, and signoff.",
  limitations: "Do not promise a refund until policy is checked.",
};

function target(id: string) {
  const model = getTargetModel(id);
  if (!model) throw new Error(`missing target ${id}`);
  return model;
}

describe("compileTargetPrompt", () => {
  it("renders Anthropic XML sections and passes user content through verbatim", () => {
    const model = target("claude-fable-5");
    const compiled = compileTargetPrompt(
      { ...envelope, context: "Check a && b, x < y, and generics like Array<string>." },
      model,
      { effortId: getDefaultEffortId(model) }
    );

    expect(compiled).toContain("<goal>");
    expect(compiled).toContain("</goal>");
    expect(compiled).toContain("<task>");
    expect(compiled).toContain("</task>");
    // The tags are delimiters, not real XML — entity-escaping would corrupt
    // code and prose the target model is meant to read as written.
    expect(compiled).toContain("Check a && b, x < y, and generics like Array<string>.");
    expect(compiled).not.toContain("&amp;");
    expect(compiled).not.toContain("&lt;");
  });

  it("renders the agentic preset's special command for models that declare it and skips it elsewhere", () => {
    const fable = target("claude-fable-5");
    const withCommand = compileTargetPrompt(envelope, fable, {
      effortId: getDefaultEffortId(fable),
      presetId: "agentic",
    });
    expect(withCommand).toContain("Ground progress:");
    expect(withCommand).toContain("audit each claim against observable evidence");

    const gpt = target("gpt-5-5");
    const withoutCommand = compileTargetPrompt(envelope, gpt, {
      effortId: "medium",
      presetId: "agentic",
    });
    expect(withoutCommand).toContain("Preset: Agentic");
    expect(withoutCommand).not.toContain("Ground progress:");
  });

  it("omits empty sections instead of rendering blank tags", () => {
    const model = target("claude-sonnet-5");
    const compiled = compileTargetPrompt(
      { goal: "", request: "Summarize this note.", context: "", expectedFormat: "", limitations: "" },
      model,
      { effortId: getDefaultEffortId(model) }
    );

    expect(compiled).toContain("<task>");
    expect(compiled).not.toContain("<goal>");
    expect(compiled).not.toContain("<context>");
    expect(compiled).not.toContain("<output_format>");
    expect(compiled).not.toContain("<constraints>");
  });

  it("keeps Gemini's main task and negative constraints at the absolute end", () => {
    const model = target("gemini-3-5-flash");
    const compiled = compileTargetPrompt(envelope, model, { effortId: "high" });
    const mainTask = compiled.indexOf("Main task:");
    const constraints = compiled.indexOf("Negative constraints:");

    expect(mainTask).toBeGreaterThan(0);
    expect(constraints).toBeGreaterThan(mainTask);
    expect(compiled).not.toContain("Target model:");
    expect(compiled).not.toContain(model.label);
    expect(compiled.endsWith("Do not promise a refund until policy is checked.")).toBe(true);
  });

  it("can disable Gemini bottom constraints when the toggle is off", () => {
    const model = target("gemini-2-5-pro");
    const compiled = compileTargetPrompt(envelope, model, {
      effortId: "medium",
      toggles: { bottomConstraints: false },
    });

    expect(compiled.trim().endsWith(envelope.request)).toBe(true);
    expect(compiled.indexOf("Negative constraints:")).toBeLessThan(compiled.indexOf("Main task:"));
  });

  it("renders OpenAI prompts with a Markdown hierarchy and reasoning effort", () => {
    const model = target("gpt-5-5");
    const compiled = compileTargetPrompt(envelope, model, { effortId: "medium" });

    expect(compiled).toContain("# Role");
    expect(compiled).toContain("## Instructions");
    expect(compiled).toContain("Use medium reasoning effort");
    expect(compiled).toContain("## Output format");
    expect(compiled).not.toContain(model.label);
  });

  it("preserves the goal in OpenAI prompts when Markdown hierarchy is disabled", () => {
    const model = target("gpt-5-5");
    const compiled = compileTargetPrompt(envelope, model, {
      effortId: "medium",
      toggles: { markdownHierarchy: false },
    });

    expect(compiled).toContain(`Goal:\n${envelope.goal}`);
    expect(compiled.indexOf("Goal:")).toBeLessThan(compiled.indexOf("Context:"));
    expect(compiled).toContain(`Task:\n${envelope.request}`);
  });

  it("applies preset guidance and toggle effects", () => {
    const model = target("gpt-5-4");
    const compiled = compileTargetPrompt(envelope, model, {
      effortId: "high",
      presetId: "coding",
      toggles: { cot: true },
    });

    expect(compiled).toContain("Preset: Coding");
    expect(compiled).toContain("software engineering task");
    expect(compiled).toContain("Reason through the task internally");
  });

  it("rejects unknown effort and toggle ids", () => {
    const model = target("gpt-5-5");
    expect(() => compileTargetPrompt(envelope, model, { effortId: "turbo" })).toThrow(/Unknown effort/);
    expect(() =>
      compileTargetPrompt(envelope, model, {
        effortId: "medium",
        toggles: { madeUp: true } as never,
      })
    ).toThrow(/Unknown toggle/);
  });
});
