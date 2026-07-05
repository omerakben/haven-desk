"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Lock, Sparkles, StickyNote } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { ExtractTasksButton } from "@/components/tools/ExtractTasksButton";
import { useIsMac } from "@/hooks/useIsMac";
import { downloadText } from "@/lib/download";
import { countWords, type SensitiveSpan } from "@/lib/smartGuide";
import { deriveNoteTitle } from "@/lib/resultTitle";

type FactDTO = { id: string; key: string | null; value: string; neverShare: boolean };
type MemoryRow = FactDTO & { status: string };
type Receipt = { id: string; createdAt: string; target: string; wordCount: number; factCount: number };

function renderTask(task: string, spans: SensitiveSpan[]) {
  if (spans.length === 0) return task;
  const out: React.ReactNode[] = [];
  let cursor = 0;
  spans.forEach((s, i) => {
    if (s.start > cursor) out.push(task.slice(cursor, s.start));
    out.push(
      <mark key={i} className="rounded bg-warning/25 px-0.5" title={`Looks like ${SPAN_LABEL[s.kind]} — review before you share`}>
        {task.slice(s.start, s.end)}
      </mark>,
    );
    cursor = s.end;
  });
  if (cursor < task.length) out.push(task.slice(cursor));
  return out;
}

const SPAN_LABEL: Record<SensitiveSpan["kind"], string> = {
  email: "an email address",
  phone: "a phone number",
  card: "a card number",
  ssn: "an SSN",
  "locked-fact": "a locked fact",
};

export function SmartGuideComposer({
  initialTask,
  initialSource,
}: {
  /** Prefill from a result-bar "Ask a bigger AI" handoff (one-time, consumed by the wrapper). */
  initialTask?: string;
  initialSource?: string;
} = {}) {
  const isMac = useIsMac();
  const [facts, setFacts] = useState<FactDTO[]>([]);
  const [task, setTask] = useState(initialTask ?? "");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [bundle, setBundle] = useState("");
  const [spans, setSpans] = useState<SensitiveSpan[]>([]);
  const [included, setIncluded] = useState(0);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [pasteBack, setPasteBack] = useState("");
  const [savedNote, setSavedNote] = useState(false);
  const [inFlight, setInFlight] = useState(false);
  const busyRef = useRef(false);
  const showInitialSource = Boolean(initialSource && initialTask && task === initialTask);

  // Candidate facts — client-fetched (hermetic for e2e), filtered to active.
  useEffect(() => {
    let active = true;
    fetch("/api/memory")
      .then((r) => r.json())
      .then((d: { facts?: MemoryRow[] }) => {
        if (!active) return;
        setFacts(
          (d.facts ?? [])
            .filter((f) => f.status === "active")
            .map((f) => ({ id: f.id, key: f.key, value: f.value, neverShare: f.neverShare })),
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Recent hand-offs.
  useEffect(() => {
    let active = true;
    fetch("/api/smart-guide/receipt")
      .then((r) => r.json())
      .then((d: { receipts?: Receipt[] }) => {
        if (active) setReceipts(d.receipts ?? []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Debounced server-composed preview: the SERVER strips locked facts, so this
  // is exactly what a Copy/Download would carry. Never persists anything.
  useEffect(() => {
    let stale = false;
    const t = task.trim();
    const ids = [...checked];
    // Both branches' state updates live inside this callback (never synchronously
    // in the effect body) — a 0ms delay clears the preview on the same tick the
    // task is emptied, while the 350ms delay debounces the server round-trip.
    const handle = setTimeout(
      async () => {
        if (!t) {
          if (!stale) {
            setBundle("");
            setSpans([]);
            setIncluded(0);
          }
          return;
        }
        try {
          // Send the RAW task (not trimmed) — the route runs findSensitiveSpans
          // on exactly what it receives, and renderTask() below renders those
          // offsets over the untrimmed `task` state, so the two must match.
          // composeFrontierBundle trims internally when building the bundle,
          // so the hand-off output is unaffected either way.
          const res = await fetch("/api/smart-guide/bundle", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ task, factIds: ids }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            bundle?: string;
            sensitiveSpans?: SensitiveSpan[];
            includedFactCount?: number;
          };
          if (stale) return;
          if (!res.ok) {
            setBundle("");
            return;
          }
          setBundle(data.bundle ?? "");
          setSpans(data.sensitiveSpans ?? []);
          setIncluded(data.includedFactCount ?? 0);
        } catch {
          /* preview is best-effort */
        }
      },
      t ? 350 : 0,
    );
    return () => {
      stale = true;
      clearTimeout(handle);
    };
  }, [task, checked]);

  function toggle(f: FactDTO) {
    if (f.neverShare) return; // locked — the server strips it anyway
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(f.id)) next.delete(f.id);
      else next.add(f.id);
      return next;
    });
  }

  // ONE atomic server call per hand-off: the bundle is recomposed from the
  // current checkboxes at click time (never the cached preview — an untick
  // just before Copy can't ship stale consent) and the receipt is written from
  // server-computed counts (a client can't lie about what actually left). The
  // preview above stays in sync with whatever this call returns.
  async function handOff(target: "clipboard" | "download") {
    if (!bundle || inFlight) return;
    setInFlight(true);
    try {
      const res = await fetch("/api/smart-guide/bundle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task, factIds: [...checked], handoff: { target } }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        bundle?: string;
        sensitiveSpans?: SensitiveSpan[];
        includedFactCount?: number;
        receipt?: Receipt;
        error?: string;
      };
      if (!res.ok || typeof data.bundle !== "string") {
        toast.error(data.error || "Couldn't build the hand-off");
        return;
      }

      setBundle(data.bundle);
      setSpans(data.sensitiveSpans ?? []);
      setIncluded(data.includedFactCount ?? 0);

      if (target === "clipboard") {
        try {
          await navigator.clipboard.writeText(data.bundle);
        } catch {
          toast.error("Couldn't copy — try Download");
          return;
        }
        toast.success("Copied — paste it into your AI");
      } else {
        downloadText("haven-desk-handoff.md", data.bundle, "text/markdown;charset=utf-8");
        toast.success("Downloaded haven-desk-handoff.md");
      }

      if (data.receipt) setReceipts((prev) => [data.receipt as Receipt, ...prev].slice(0, 20));
    } catch {
      toast.error("Couldn't reach the hand-off — nothing was sent");
    } finally {
      setInFlight(false);
    }
  }

  async function copy() {
    await handOff("clipboard");
  }

  async function download() {
    await handOff("download");
  }

  async function saveNote() {
    const snapshot = pasteBack;
    if (!snapshot.trim() || savedNote || busyRef.current) return;
    busyRef.current = true;
    try {
      const res = await fetch("/api/ideas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: deriveNoteTitle(snapshot, "Frontier answer"),
          content: snapshot,
          frontierDerived: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't save");
      setSavedNote(true);
      toast.success("Saved as a note", {
        action: { label: "Open", onClick: () => { window.location.href = "/tools/notes"; } },
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      busyRef.current = false;
    }
  }

  async function suggestFacts() {
    const snapshot = pasteBack;
    if (!snapshot.trim() || busyRef.current) return;
    busyRef.current = true;
    try {
      const res = await fetch("/api/memory/learn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: snapshot, frontierDerived: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Nothing to learn");
      toast.success(`Suggested ${data.created ?? 0} fact(s) — review in Memory`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Nothing to learn");
    } finally {
      busyRef.current = false;
    }
  }

  const downloadPrimary = isMac;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Smart Guide</h1>
        <p className="mt-1 text-muted-foreground">
          Compose a prompt on your machine, carry it to a bigger AI by hand, and bring the answer
          back. Nothing is sent for you.
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="sg-task">What do you need help with?</Label>
        {showInitialSource ? (
          // App-initiated prefill gets visible provenance — it must never
          // read as something the user typed themselves.
          <p className="text-xs text-muted-foreground">
            Brought from {initialSource} — review before you share.
          </p>
        ) : null}
        <Textarea
          id="sg-task"
          rows={5}
          value={task}
          onChange={(e) => setTask(e.target.value)}
          placeholder="Paste the task the local model couldn't handle — a contract clause, a hard email…"
        />
        {spans.length > 0 && (
          <div className="rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              Looks like personal info you typed — review before you share:
            </p>
            <p className="whitespace-pre-wrap break-words">{renderTask(task, spans)}</p>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Include facts (nothing is ticked for you)</p>
        {facts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No saved facts yet.</p>
        ) : (
          <div className="space-y-1.5">
            {facts.map((f) => (
              <label
                key={f.id}
                className="flex items-center gap-3 rounded-md border border-border bg-card px-3 py-2 text-sm"
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0"
                  checked={checked.has(f.id)}
                  disabled={f.neverShare}
                  onChange={() => toggle(f)}
                  aria-label={`Include fact: ${f.value.slice(0, 40)}`}
                />
                <span className={f.neverShare ? "flex-1 text-muted-foreground" : "flex-1"}>
                  {f.key ? `${f.key}: ` : ""}
                  {f.value}
                </span>
                {f.neverShare && (
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Lock className="h-3.5 w-3.5" /> Locked
                  </span>
                )}
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Preview — exactly what will be shared</p>
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/40 p-3 text-sm">
          {bundle || "Type a task above to build the hand-off."}
        </pre>
        {bundle && (
          <p className="text-xs text-muted-foreground">
            {included} fact{included === 1 ? "" : "s"} included · {countWords(bundle)} words
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant={downloadPrimary ? "default" : "outline"} onClick={download} disabled={!bundle || inFlight}>
          <Download className="mr-1.5 h-4 w-4" /> Download .md
        </Button>
        <Button variant={downloadPrimary ? "outline" : "default"} onClick={copy} disabled={!bundle || inFlight}>
          <Copy className="mr-1.5 h-4 w-4" /> Copy
        </Button>
        {isMac && (
          <span className="text-xs text-muted-foreground">
            On macOS, copied text can sync to your Apple devices — Download keeps it here.
          </span>
        )}
      </div>

      <div className="space-y-2 border-t border-border pt-5">
        <Label htmlFor="sg-answer">Paste the answer back</Label>
        <Textarea
          id="sg-answer"
          rows={5}
          value={pasteBack}
          onChange={(e) => {
            setPasteBack(e.target.value);
            setSavedNote(false);
          }}
          placeholder="Paste the reply from your AI here to save it or turn it into tasks."
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 px-2 text-xs"
            onClick={saveNote}
            disabled={!pasteBack.trim() || savedNote}
          >
            {savedNote ? <Check className="mr-1 h-3.5 w-3.5" /> : <StickyNote className="mr-1 h-3.5 w-3.5" />}
            {savedNote ? "Saved" : "Save as note"}
          </Button>
          <ExtractTasksButton text={pasteBack} label="Turn into tasks" />
          <Button
            variant="outline"
            size="sm"
            className="h-8 px-2 text-xs"
            onClick={suggestFacts}
            disabled={!pasteBack.trim()}
          >
            <Sparkles className="mr-1 h-3.5 w-3.5" /> Suggest facts from this
          </Button>
        </div>
      </div>

      <div className="space-y-2 border-t border-border pt-5">
        <p className="text-sm font-medium">Recent hand-offs</p>
        {receipts.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing handed off yet.</p>
        ) : (
          <Card>
            <CardContent className="divide-y divide-border p-0">
              {receipts.map((r) => (
                <div key={r.id} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span className="capitalize">{r.target}</span>
                  <span className="text-xs text-muted-foreground">
                    {r.wordCount} words · {r.factCount} fact{r.factCount === 1 ? "" : "s"} ·{" "}
                    {new Date(r.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
