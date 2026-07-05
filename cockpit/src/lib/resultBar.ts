// Pure rules for the universal result bar: which outcome buttons appear under
// which everyday tool's answer. One matrix, decided in the design round and
// pinned by resultBar.test.ts, instead of four hand-rolled row components that
// had already drifted (three "Save it:"/"Use it:" variants before this).

import type { QuickActionCategory } from "@/lib/quickActions";

export type ResultBarSurface =
  | "quick-actions"
  | "email-writer"
  | "template-runner"
  | "image"
  | "refine"
  | "harness"
  | "note";

export type ResultBarButtons = {
  note: boolean;
  tasks: boolean;
  email: boolean;
  /** Rendered only when Smart Guide is enabled (the flag gates it at runtime). */
  biggerAi: boolean;
};

/**
 * Email visibility for a Quick Action result, derived from category rather
 * than a per-action flag (a forgotten flag would fail open): every "write"
 * output already IS a message, and handing an "improve" transform back to the
 * email brief would re-draft the user's just-fixed text. Organize + plan
 * outputs are content-shaped — "email this summary/plan" is the real use.
 */
export function emailableQuickAction(category: QuickActionCategory): boolean {
  return category === "organize" || category === "plan";
}

export function resultBarButtons(
  surface: ResultBarSurface,
  quickActionCategory?: QuickActionCategory
): ResultBarButtons {
  switch (surface) {
    case "quick-actions":
      return {
        note: true,
        tasks: true,
        email: quickActionCategory ? emailableQuickAction(quickActionCategory) : false,
        biggerAi: true,
      };
    // Surfaces with a native persist path (Save draft / Save this result)
    // suppress Save-note — two adjacent saves with different destinations
    // would be confusing, and those results already have a home.
    case "email-writer":
      return { note: false, tasks: false, email: false, biggerAi: true };
    case "template-runner":
      return { note: false, tasks: true, email: true, biggerAi: true };
    case "image":
      return { note: true, tasks: true, email: true, biggerAi: true };
    case "refine":
      return { note: true, tasks: true, email: false, biggerAi: true };
    case "harness":
      // A harness spec is a build plan: tasks are the natural next step, and
      // "Ask a bigger AI" is the real workflow (design locally, carry the spec
      // to the frontier agent that implements it). Emailing a spec is not.
      return { note: true, tasks: true, email: false, biggerAi: true };
    case "note":
      // A saved note already is a note; and notes are a library, not a result
      // surface — no bigger-AI escalation from the archive in v1.
      return { note: false, tasks: true, email: true, biggerAi: false };
  }
}

// ── Smart Guide handoff envelope ─────────────────────────────────────────────
// "Ask a bigger AI" carries the visible result text into the composer's
// free-text box via a one-time sessionStorage handoff (the same pattern as
// Email Writer — not the URL: results can be long and private). The envelope also
// names the source surface so the composer can show provenance ("Brought from
// Quick Actions — review before you share") instead of the text appearing
// user-typed.

export const EMAIL_BRIEF_KEY = "havendesk:email-brief";
export const SMART_GUIDE_TASK_KEY = "haven.smartGuide.task";

export type SmartGuideHandoff = { text: string; source: string };

export function packSmartGuideHandoff(text: string, source: string): string {
  return JSON.stringify({ text, source });
}

export function readSmartGuideHandoff(raw: string | null): SmartGuideHandoff | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as { text?: unknown }).text === "string" &&
      typeof (parsed as { source?: unknown }).source === "string"
    ) {
      return { text: (parsed as { text: string }).text, source: (parsed as { source: string }).source };
    }
    return null;
  } catch {
    return null;
  }
}
