"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Circle, Square } from "lucide-react";
import { toast } from "sonner";

import { useAiTool } from "@/hooks/useAiTool";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { VoiceTextarea } from "@/components/tools/VoiceTextarea";
import { AiOutput } from "@/components/tools/AiOutput";
import { RefineRow } from "@/components/tools/RefineRow";
import { ResultBar } from "@/components/tools/ResultBar";
import { ErrorAlert } from "@/components/ErrorAlert";
import { usePlaceholder } from "@/hooks/useToolHints";
import { EditHintButton } from "@/components/EditHintButton";
import {
  HARNESS_DIMENSIONS,
  HARNESS_SOURCES,
  type HarnessReviewResult,
  type HarnessSourceId,
} from "@/lib/harness";

const DIMENSION_BY_ID = new Map(HARNESS_DIMENSIONS.map((d) => [d.id, d]));
const SOURCE_BY_ID = new Map(HARNESS_SOURCES.map((s) => [s.id, s]));

function sourceLine(ids: readonly HarnessSourceId[]): string {
  // De-duped: two LangChain articles cite as one "LangChain", not a stutter.
  const publishers = ids.map((id) => SOURCE_BY_ID.get(id)?.publisher).filter((p): p is string => !!p);
  return [...new Set(publishers)].join(" · ");
}

export function HarnessBuilder() {
  const [note, setNote] = useState("");
  const [review, setReview] = useState<HarnessReviewResult | null>(null);
  // What the current review panel refers to: the streamed draft or the pasted text.
  const [reviewedSource, setReviewedSource] = useState<"draft" | "pasted" | null>(null);
  const [checking, setChecking] = useState(false);
  // Bumped on every note edit and review click, so an as-is verdict can never
  // land against (or keep describing) text that has since changed.
  const reviewGen = useRef(0);
  // Synchronous re-entry lock: `checking` state lands async, so a fast
  // double-click could fire two concurrent POSTs (ResultBar's busyRef pattern).
  const busyRef = useRef(false);
  const notePlaceholder = usePlaceholder("harness-note");

  const { output, status, error, isRunning, elapsedMs, run, refine, stop } = useAiTool({
    endpoint: "/api/harness-builder",
    buildBody: (input) => ({ note: input }),
  });
  const secs = Math.round(elapsedMs / 1000);

  // Gate the finished draft (deterministic + free, mirrors the ADR flow).
  // Generation-guarded like the as-is path: a late draft-review response must
  // not overwrite a verdict the user has since requested for other text.
  useEffect(() => {
    if (status !== "done" || !output.trim()) return;
    let cancelled = false;
    const gen = reviewGen.current;
    fetch("/api/harness-review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: output }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled && gen === reviewGen.current && d?.summary) {
          setReview(d as HarnessReviewResult);
          setReviewedSource("draft");
        }
      })
      .catch(() => {
        /* the draft is still shown; the gate just stays hidden */
      });
    return () => {
      cancelled = true;
    };
  }, [status, output]);

  async function handleDraft() {
    reviewGen.current++; // an in-flight as-is verdict must not pop up mid-draft
    setReview(null);
    setReviewedSource(null);
    await run(note);
  }

  function handleNoteChange(v: string) {
    setNote(v);
    reviewGen.current++;
    // An as-is verdict describes exact text; once that text changes it's stale.
    if (reviewedSource === "pasted") {
      setReview(null);
      setReviewedSource(null);
    }
  }

  // Review the pasted text as-is: zero model calls, works with the engine down.
  // Deliberately does NOT reset() an existing draft — a multi-minute generation
  // must never be discarded by an adjacent button; the panel's "reviewed as-is"
  // label already says what the verdict refers to.
  async function handleReviewAsIs() {
    if (busyRef.current) return;
    busyRef.current = true;
    const gen = ++reviewGen.current;
    setChecking(true);
    setReview(null);
    setReviewedSource(null);
    try {
      const res = await fetch("/api/harness-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: note }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Couldn't review the design.");
      if (!data?.summary) throw new Error("Couldn't review the design.");
      if (gen !== reviewGen.current) return; // the note changed mid-flight
      setReview(data as HarnessReviewResult);
      setReviewedSource("pasted");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't review the design.");
    } finally {
      busyRef.current = false;
      setChecking(false);
    }
  }

  const s = review?.summary;
  const showPanel = review && s && (reviewedSource === "pasted" || status === "done");
  const gaps = review?.checks.filter((c) => !c.covered) ?? [];

  return (
    <div className="mx-auto w-full max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight">Harness Builder</h1>
      <p className="mt-1 text-muted-foreground">
        Describe your agentic system and get a harness design spec — drafted by the local model,
        reviewed by a deterministic gate against the published playbook (OpenAI, Anthropic,
        LangChain): context, state, tools, verification, guardrails, stopping. Or paste a design
        you already have and review it as-is, no model needed.
      </p>

      <div className="mt-6">
        <div className="flex justify-end">
          <EditHintButton hintKey="harness-note" label="System description" />
        </div>
        <VoiceTextarea
          className="mt-1"
          rows={6}
          value={note}
          placeholder={notePlaceholder}
          onValueChange={handleNoteChange}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && note.trim() && !isRunning && !checking) {
              e.preventDefault();
              handleDraft();
            }
          }}
          disabled={isRunning}
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={handleDraft} disabled={isRunning || checking || !note.trim()}>
          {isRunning ? `Running… ${secs}s` : "Draft harness spec"}
        </Button>
        <Button
          variant="outline"
          onClick={handleReviewAsIs}
          disabled={isRunning || checking || !note.trim()}
          title="Deterministic coverage check of the text above — no model call"
        >
          {checking ? "Reviewing…" : "Review as-is"}
        </Button>
        {isRunning && (
          <Button variant="ghost" onClick={stop}>
            <Square className="mr-1 h-4 w-4" /> Stop
          </Button>
        )}
      </div>

      {error && <ErrorAlert className="mt-4" title="Draft failed" message={error} />}

      <AiOutput
        output={output}
        status={status}
        label="Harness design spec"
        exportFileName="harness-design.md"
      />

      {output && status === "done" && (
        <div className="mt-3 space-y-3">
          <RefineRow
            onRefine={(instruction) => {
              setReview(null);
              setReviewedSource(null);
              refine(instruction);
            }}
            busy={isRunning}
          />
          <ResultBar
            text={output}
            surface="harness"
            sourceLabel="Harness Builder"
            noteTitleFallback="Harness design"
          />
        </div>
      )}

      {showPanel && (
        <div className="mt-5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge
              variant={review.ok ? "secondary" : "destructive"}
              className="shrink-0 whitespace-nowrap"
            >
              {review.ok ? "GATE PASS" : "GATE BLOCK"}
            </Badge>
            <span className="text-sm text-muted-foreground">
              {s.coreCovered}/{s.core} core · {s.covered}/{s.total} dimensions covered
              {reviewedSource === "pasted" ? " · reviewed as-is (keyword scan)" : ""}
            </span>
          </div>

          <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
            {review.checks.map((c) => (
              <div
                key={c.id}
                className="flex items-center gap-2 text-sm"
                title={c.covered ? `Matched: ${c.hits.join(", ")}` : undefined}
              >
                {c.covered ? (
                  <Check className="h-4 w-4 shrink-0 text-primary" />
                ) : (
                  <Circle className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                )}
                <span className="sr-only">{c.covered ? "Covered:" : "Not covered:"}</span>
                <span className={c.covered ? "" : "text-muted-foreground"}>{c.title}</span>
                {c.core && (
                  <Badge variant="outline" className="shrink-0 whitespace-nowrap text-[10px]">
                    core
                  </Badge>
                )}
              </div>
            ))}
          </div>

          {gaps.length > 0 && (
            <div className="mt-4 space-y-2">
              {gaps.map((c) => {
                const dim = DIMENSION_BY_ID.get(c.id);
                if (!dim) return null;
                return (
                  <Card key={c.id}>
                    <CardContent className="flex items-start gap-3 py-3">
                      <Badge
                        variant={c.core ? "destructive" : "outline"}
                        className="mt-0.5 shrink-0 text-[10px]"
                      >
                        {c.core ? "ERROR" : "WARN"}
                      </Badge>
                      <div className="min-w-0 flex-1 text-sm">
                        <p className="font-medium">Not covered: {c.title}</p>
                        <p className="mt-0.5 text-muted-foreground">{dim.questions[0]}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          See: {sourceLine(dim.sources)}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      <details className="mt-10 rounded-lg border border-border p-4">
        <summary className="cursor-pointer text-sm font-medium">
          The playbook — {HARNESS_DIMENSIONS.length} dimensions and where they come from
        </summary>
        <div className="mt-3 space-y-3">
          {HARNESS_DIMENSIONS.map((d) => (
            <div key={d.id} className="text-sm">
              <div className="font-medium">
                {d.title}
                {d.core && (
                  <Badge variant="outline" className="ml-2 whitespace-nowrap text-[10px]">
                    core
                  </Badge>
                )}
              </div>
              <p className="text-muted-foreground">{d.blurb}</p>
              <p className="text-xs text-muted-foreground">{sourceLine(d.sources)}</p>
            </div>
          ))}
          <div className="border-t border-border pt-3 text-xs text-muted-foreground">
            Grounded in:{" "}
            {HARNESS_SOURCES.map((src, i) => (
              <span key={src.id}>
                {i > 0 && " · "}
                <a
                  className="underline underline-offset-2 hover:text-foreground"
                  href={src.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {src.publisher}: {src.title}
                </a>
              </span>
            ))}
          </div>
        </div>
      </details>
    </div>
  );
}
