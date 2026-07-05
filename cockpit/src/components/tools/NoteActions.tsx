"use client";

import { ResultBar } from "@/components/tools/ResultBar";

/**
 * Make a saved note actionable — now a thin wrapper over the universal
 * ResultBar (surface "note": tasks + email; it already IS a note, and notes
 * are a library rather than a result surface, so no save-note / bigger-AI).
 */
export function NoteActions({ text }: { text: string }) {
  return (
    <ResultBar
      text={text}
      surface="note"
      sourceLabel="Note"
      className="mt-2 flex flex-wrap items-center gap-2"
    />
  );
}
