"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Mail, Sparkles, StickyNote } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ExtractTasksButton } from "@/components/tools/ExtractTasksButton";
import { EMAIL_BRIEF_KEY } from "@/components/email/EmailWriter";
import { deriveNoteTitle } from "@/lib/resultTitle";
import {
  SMART_GUIDE_TASK_KEY,
  packSmartGuideHandoff,
  resultBarButtons,
  type ResultBarSurface,
} from "@/lib/resultBar";
import type { QuickActionCategory } from "@/lib/quickActions";
import { useSmartGuideFlag } from "@/hooks/useSmartGuideFlag";

// Matches the bundle route's MAX_TASK — an over-cap handoff would 413 and the
// composer's preview would dead-end silently, so trim client-side with a toast.
const HANDOFF_CAP = 80_000;

/**
 * The universal result bar: the same outcome buttons under every everyday
 * answer — Save as note, Turn into tasks, Draft an email (contextual), and
 * Ask a bigger AI (only when Smart Guide is enabled). Which buttons show is
 * the pure per-surface matrix in lib/resultBar.ts; this component owns the
 * mechanics. Replaces three drifted hand-rolled rows (ResultSaveActions,
 * the image page's row, Refine's SaveAnswer).
 */
export function ResultBar({
  text,
  surface,
  sourceLabel,
  noteTitleFallback,
  quickActionCategory,
  ideaBody,
  className,
}: {
  text: string;
  surface: ResultBarSurface;
  /** Where the text came from — shown as provenance in the Smart Guide composer. */
  sourceLabel: string;
  noteTitleFallback?: string;
  quickActionCategory?: QuickActionCategory;
  /** Override the Save-as-note POST body (the image page attaches the image). */
  ideaBody?: (snapshot: string) => Record<string, unknown>;
  className?: string;
}) {
  const router = useRouter();
  const buttons = resultBarButtons(surface, quickActionCategory);
  const smartGuideOn = useSmartGuideFlag() === true;

  // "Saved" is derived from WHICH text was saved, so a refine (new text)
  // re-arms the button without an effect.
  const [savedText, setSavedText] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  // Synchronous lock: state flags update async, so a fast double-click could
  // pass a state-based guard twice and double-write.
  const busyRef = useRef(false);
  const savedNote = savedText === text;

  async function saveNote() {
    const snapshot = text;
    if (!snapshot.trim() || savedNote || busyRef.current) return;
    busyRef.current = true;
    setSavingNote(true);
    try {
      const body = ideaBody
        ? ideaBody(snapshot)
        : { title: deriveNoteTitle(snapshot, noteTitleFallback ?? sourceLabel), content: snapshot };
      const res = await fetch("/api/ideas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't save");
      setSavedText(snapshot);
      toast.success("Saved as a note", {
        action: {
          label: "Open",
          onClick: () => {
            window.location.href = "/tools/notes";
          },
        },
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      busyRef.current = false;
      setSavingNote(false);
    }
  }

  function draftEmail() {
    if (!text.trim()) return;
    // One-time handoff via sessionStorage (not the URL — results can be long
    // and private); the Email Writer consumes it on mount.
    try {
      sessionStorage.setItem(EMAIL_BRIEF_KEY, text);
    } catch {
      /* private mode / storage disabled — fall through to an empty composer */
    }
    router.push("/tools/email-writer");
  }

  function askBiggerAi() {
    let snapshot = text;
    if (!snapshot.trim()) return;
    if (snapshot.length > HANDOFF_CAP) {
      snapshot = snapshot.slice(0, HANDOFF_CAP - 1000);
      toast.info("Trimmed the text to fit the hand-off limit — review it in the composer.");
    }
    try {
      sessionStorage.setItem(SMART_GUIDE_TASK_KEY, packSmartGuideHandoff(snapshot, sourceLabel));
    } catch {
      /* storage disabled — the composer opens empty */
    }
    router.push("/tools/smart-guide");
  }

  const showBiggerAi = buttons.biggerAi && smartGuideOn;
  if (!buttons.note && !buttons.tasks && !buttons.email && !showBiggerAi) return null;

  return (
    <div className={className ?? "mt-3 flex flex-wrap items-center gap-2"}>
      <span className="text-xs text-muted-foreground">Use it:</span>
      {buttons.note && (
        <Button
          variant="outline"
          size="sm"
          className="h-8 px-2 text-xs"
          onClick={saveNote}
          disabled={!text || savingNote || savedNote}
        >
          {savedNote ? (
            <Check className="mr-1 h-3.5 w-3.5" />
          ) : (
            <StickyNote className="mr-1 h-3.5 w-3.5" />
          )}
          {savedNote ? "Saved" : "Save as note"}
        </Button>
      )}
      {buttons.tasks && <ExtractTasksButton text={text} label="Turn into tasks" />}
      {buttons.email && (
        <Button
          variant="outline"
          size="sm"
          className="h-8 px-2 text-xs"
          onClick={draftEmail}
          disabled={!text}
        >
          <Mail className="mr-1 h-3.5 w-3.5" /> Draft an email
        </Button>
      )}
      {showBiggerAi && (
        <Button
          variant="outline"
          size="sm"
          className="h-8 px-2 text-xs"
          onClick={askBiggerAi}
          disabled={!text}
        >
          <Sparkles className="mr-1 h-3.5 w-3.5" /> Ask a bigger AI
        </Button>
      )}
    </div>
  );
}
