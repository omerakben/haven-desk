import { describe, expect, it } from "vitest";

import { QUICK_ACTIONS } from "./quickActions";
import {
  EMAIL_BRIEF_KEY,
  SMART_GUIDE_TASK_KEY,
  emailableQuickAction,
  packSmartGuideHandoff,
  readSmartGuideHandoff,
  resultBarButtons,
} from "./resultBar";

describe("resultBarButtons", () => {
  it("pins the per-surface visibility matrix from the design round", () => {
    expect(resultBarButtons("quick-actions", "organize")).toEqual({
      note: true,
      tasks: true,
      email: true,
      biggerAi: true,
    });
    expect(resultBarButtons("quick-actions", "write")).toEqual({
      note: true,
      tasks: true,
      email: false, // a write action's output IS a message — emailing it is circular
      biggerAi: true,
    });
    expect(resultBarButtons("quick-actions", "improve")).toEqual({
      note: true,
      tasks: true,
      email: false, // handing a fixed text back to the email BRIEF would re-draft it
      biggerAi: true,
    });
    expect(resultBarButtons("email-writer")).toEqual({
      note: false, // native "Save draft" owns persistence there
      tasks: false,
      email: false,
      biggerAi: true,
    });
    expect(resultBarButtons("template-runner")).toEqual({
      note: false, // native "Save this result" owns persistence there
      tasks: true,
      email: true,
      biggerAi: true,
    });
    expect(resultBarButtons("image")).toEqual({
      note: true,
      tasks: true,
      email: true,
      biggerAi: true,
    });
    expect(resultBarButtons("refine")).toEqual({
      note: true,
      tasks: true,
      email: false,
      biggerAi: true,
    });
    expect(resultBarButtons("harness")).toEqual({
      note: true,
      tasks: true, // a harness spec is a build plan — tasks are the natural next step
      email: false,
      biggerAi: true, // design locally, carry the spec to the frontier agent that implements it
    });
    expect(resultBarButtons("note")).toEqual({
      note: false, // it already IS a note
      tasks: true,
      email: true,
      biggerAi: false, // notes are a library, not a result surface (v1)
    });
  });
});

describe("emailableQuickAction", () => {
  it("derives email visibility from category: organize + plan only", () => {
    expect(emailableQuickAction("organize")).toBe(true);
    expect(emailableQuickAction("plan")).toBe(true);
    expect(emailableQuickAction("write")).toBe(false);
    expect(emailableQuickAction("improve")).toBe(false);
  });

  it("pins the exact emailable action ids so a category change is a conscious decision", () => {
    const emailable = QUICK_ACTIONS.filter((a) => emailableQuickAction(a.category))
      .map((a) => a.id)
      .sort();
    expect(emailable).toEqual([
      "explain-simply",
      "find-action-items",
      "key-points",
      "meal-plan",
      "notes-to-list",
      "packing-list",
      "plan-week",
      "study-plan",
      "summarize",
    ]);
  });
});

describe("smart-guide handoff envelope", () => {
  it("round-trips text and source through the sessionStorage payload", () => {
    const packed = packSmartGuideHandoff("clause text", "Quick Actions");
    const parsed = readSmartGuideHandoff(packed);
    expect(parsed).toEqual({ text: "clause text", source: "Quick Actions" });
  });

  it("rejects malformed payloads instead of throwing", () => {
    expect(readSmartGuideHandoff("not json")).toBeNull();
    expect(readSmartGuideHandoff(JSON.stringify({ nope: 1 }))).toBeNull();
    expect(readSmartGuideHandoff(JSON.stringify({ text: 42, source: "x" }))).toBeNull();
    expect(readSmartGuideHandoff(null)).toBeNull();
  });

  it("keeps the storage key stable", () => {
    expect(EMAIL_BRIEF_KEY).toBe("havendesk:email-brief");
    expect(SMART_GUIDE_TASK_KEY).toBe("haven.smartGuide.task");
  });
});
