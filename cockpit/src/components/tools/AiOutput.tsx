"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Download, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Markdown } from "@/components/Markdown";
import { downloadText } from "@/lib/download";
import type { AiToolStatus } from "@/hooks/useAiTool";

/** Shared streamed-output panel: renders markdown, copies raw text, shows a streaming indicator. */
export function AiOutput({
  output,
  status,
  label = "Output",
  exportLabel = "Export",
  exportFileName,
}: {
  output: string;
  status: AiToolStatus;
  label?: string;
  exportLabel?: string;
  /** Stable download name; without it the (possibly dynamic) label is sanitized. */
  exportFileName?: string;
}) {
  // The panel mirrors one specific result: track WHICH output it was opened
  // for, so it closes by derivation when the output changes (a new run, a
  // refine, or the optimizer's mode flip) — no effect needed.
  const [manualCopyFor, setManualCopyFor] = useState<string | null>(null);
  const manualCopyOpen = manualCopyFor !== null && manualCopyFor === output && Boolean(output);
  const manualCopyRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!manualCopyOpen) return;
    const id = window.requestAnimationFrame(() => {
      manualCopyRef.current?.focus();
      manualCopyRef.current?.select();
    });
    return () => window.cancelAnimationFrame(id);
  }, [manualCopyOpen]);

  if (!output && status !== "streaming") return null;
  const streaming = status === "streaming";

  function copyWithHiddenTextarea() {
    const textarea = document.createElement("textarea");
    textarea.value = output;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, output.length);

    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      document.body.removeChild(textarea);
    }
  }

  function showManualCopy() {
    setManualCopyFor(output);
    toast.error("Copy failed. Raw text is selected below.");
  }

  async function copyOutput() {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(output);
        setManualCopyFor(null);
        toast.success("Copied");
        return;
      } catch {
        // Fall through to the legacy path below.
      }
    }

    if (copyWithHiddenTextarea()) {
      setManualCopyFor(null);
      toast.success("Copied");
      return;
    }

    showManualCopy();
  }

  return (
    <Card className="mt-6 min-w-0 shadow-md">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 py-3">
        <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          {label}
          {streaming && (
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-primary" />
          )}
        </CardTitle>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            disabled={!output}
            onClick={() => {
              void copyOutput();
            }}
          >
            <Copy className="mr-1 h-4 w-4" /> Copy
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={!output}
            onClick={() =>
              downloadText(
                exportFileName ?? `${label.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "")}.md`,
                output,
                "text/markdown"
              )
            }
            title="Download as Markdown"
          >
            <Download className="mr-1 h-4 w-4" /> {exportLabel}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {output ? (
          <Markdown>{output}</Markdown>
        ) : (
          <p className="text-sm text-muted-foreground">Thinking…</p>
        )}
        {manualCopyOpen && output && (
          <div className="mt-4 rounded-md border border-border bg-muted/40 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">Manual copy</p>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                aria-label="Close manual copy"
                onClick={() => setManualCopyFor(null)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <textarea
              ref={manualCopyRef}
              readOnly
              aria-label={`${label} raw text`}
              value={output}
              rows={Math.min(8, Math.max(4, output.split("\n").length))}
              className="min-h-28 w-full resize-y rounded-md border border-input bg-background px-3 py-2 font-mono text-xs text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              onFocus={(e) => e.currentTarget.select()}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
