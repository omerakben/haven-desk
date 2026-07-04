"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, SlidersHorizontal, Square, X } from "lucide-react";
import { toast } from "sonner";

import { useAiTool, type AiToolStatus } from "@/hooks/useAiTool";
import {
  getDefaultEffortId,
  getModelsForProvider,
  getTargetModel,
  PROVIDER_LABELS,
  PROVIDERS,
  TARGET_PRESETS,
  TOGGLE_OPTIONS,
  type TargetProvider,
  type ToggleId,
} from "@/lib/optimizer/targets";
import { AiOutput } from "@/components/tools/AiOutput";
import { ErrorAlert } from "@/components/ErrorAlert";
import { RefineRow } from "@/components/tools/RefineRow";
import { VoiceTextarea } from "@/components/tools/VoiceTextarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type CompileResponse = {
  compiled: string;
  envelope: {
    goal: string;
    request: string;
    context: string;
    expectedFormat: string;
    limitations: string;
  };
  target: {
    id: string;
    label: string;
    provider: TargetProvider;
    effortLabel: string;
    presetLabel: string | null;
  };
  chars: number;
};

const NO_MODEL = "none";
const NO_EFFORT = "__unset_effort__";

async function savePrompt(original: string, optimized: string, source = "optimizer") {
  const res = await fetch("/api/prompts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ original, optimized, source }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Couldn't save the prompt.");
  }
}

/** Wall-clock elapsed ticker (module-level: Date.now is impure in render scope). */
function startWallClockTimer(onTick: (ms: number) => void): ReturnType<typeof setInterval> {
  const startedAt = Date.now();
  return setInterval(() => onTick(Date.now() - startedAt), 250);
}

function formatChars(chars: number) {
  return new Intl.NumberFormat("en-US").format(chars);
}

function toggleClass(active: boolean) {
  return active
    ? "border-primary bg-primary/10 text-primary"
    : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:bg-accent/60";
}

function inferSuggestedPresetId(prompt: string): string | null {
  // The suggestion is a hint; scanning the first 5k chars is representative
  // and keeps per-keystroke work flat on prompts up to the 80k cap.
  const text = prompt.slice(0, 5_000).toLowerCase();
  if (!text.trim()) return null;

  // Coding keywords win first: everyday writing verbs (write/draft) show up in
  // most coding prompts ("write a function…"), so checking writing first would
  // mis-suggest Writing for them.
  if (/\b(code|bug|api|test|typescript|javascript|component|function|refactor|stack trace|schema|endpoint)\b/.test(text)) {
    return "coding";
  }
  if (/\b(email|reply|message|letter|draft|write|rewrite|tone|friendly|formal|newsletter|post|copy|summary)\b/.test(text)) {
    return "writing";
  }
  if (/\b(agent|workflow|multi-step|browser|research|debug|diagnose|validate|qa|plan|handoff|evidence)\b/.test(text)) {
    return "agentic";
  }

  return null;
}

export function PromptOptimizer() {
  const [input, setInput] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [provider, setProvider] = useState<TargetProvider>("anthropic");
  const [modelId, setModelId] = useState("");
  const [effortId, setEffortId] = useState("");
  const [toggles, setToggles] = useState<Partial<Record<ToggleId, boolean>>>({});
  const [presetId, setPresetId] = useState<string | null>(null);
  const [compiled, setCompiled] = useState("");
  const [compiledMeta, setCompiledMeta] = useState<CompileResponse["target"] | null>(null);
  const [compiledChars, setCompiledChars] = useState(0);
  const [compileStatus, setCompileStatus] = useState<AiToolStatus>("idle");
  const [compileError, setCompileError] = useState<string | null>(null);
  const [compileElapsedMs, setCompileElapsedMs] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  // One snapshot per run path: the two outputs live in separate state
  // (useAiTool vs compile), so a shared ref could pair a stale output with
  // an input that never produced it (the audited save-after-run guarantee).
  const lastOptimizeInput = useRef("");
  const lastCompileInput = useRef("");
  const compileAbort = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isMounted = useRef(true);

  const models = useMemo(() => getModelsForProvider(provider), [provider]);
  const target = modelId ? getTargetModel(modelId) : undefined;
  const targetActive = Boolean(target);
  const suggestedPresetId = useMemo(() => inferSuggestedPresetId(input), [input]);

  const {
    output,
    status,
    error,
    isRunning,
    elapsedMs,
    run,
    refine,
    stop,
  } = useAiTool({
    endpoint: "/api/optimize",
    buildBody: (prompt) => ({ prompt }),
  });

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      compileAbort.current?.abort();
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  function clearCompileTimer() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  function abortCompileRun() {
    compileAbort.current?.abort();
  }

  function seedTarget(nextModelId: string) {
    abortCompileRun();
    if (!nextModelId) {
      setModelId("");
      setEffortId("");
      setToggles({});
      setPresetId(null);
      setCompiled("");
      setCompiledMeta(null);
      setCompiledChars(0);
      setCompileStatus("idle");
      setCompileError(null);
      setSaved(false);
      return;
    }
    const next = getTargetModel(nextModelId);
    if (!next) return;
    setModelId(next.id);
    setProvider(next.provider);
    setEffortId(getDefaultEffortId(next));
    setToggles(next.toggleDefaults);
    setPresetId(null);
    setCompiled("");
    setCompiledMeta(null);
    setCompiledChars(0);
    setCompileStatus("idle");
    setCompileError(null);
    setSaved(false);
  }

  function chooseProvider(nextProvider: TargetProvider) {
    if (target?.provider !== nextProvider) abortCompileRun();
    setProvider(nextProvider);
    if (target?.provider !== nextProvider) seedTarget("");
  }

  function applyPreset(nextPresetId: string) {
    const preset = TARGET_PRESETS.find((p) => p.id === nextPresetId);
    if (!preset || !target) return;
    const nextPresetIdOrNull = presetId === nextPresetId ? null : nextPresetId;
    setPresetId(nextPresetIdOrNull);
    setToggles(nextPresetIdOrNull ? { ...target.toggleDefaults, ...preset.toggles } : target.toggleDefaults);
    setSaved(false);
  }

  async function runDefault() {
    setSaved(false);
    lastOptimizeInput.current = input;
    await run(input);
  }

  async function runTargetCompile() {
    if (!target) return;
    setSaved(false);
    setCompiled("");
    setCompiledMeta(null);
    setCompiledChars(0);
    setCompileError(null);
    setCompileStatus("streaming");
    setCompileElapsedMs(0);
    lastCompileInput.current = input;

    abortCompileRun();
    clearCompileTimer();
    // Wall-clock elapsed (matches useAiTool) — interval ticks undercount in
    // throttled background tabs, exactly the tabbed-away long-compile case.
    timerRef.current = startWallClockTimer(setCompileElapsedMs);
    const ctrl = new AbortController();
    compileAbort.current = ctrl;

    try {
      const res = await fetch("/api/optimize/compile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: input, targetId: target.id, effortId, toggles, presetId }),
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
      const payload = data as CompileResponse;
      if (!isMounted.current || compileAbort.current !== ctrl) return;
      setCompiled(payload.compiled);
      setCompiledMeta(payload.target);
      setCompiledChars(payload.chars);
      setCompileStatus("done");
    } catch (e) {
      if (!isMounted.current || compileAbort.current !== ctrl) return;
      if (e instanceof DOMException && e.name === "AbortError") {
        setCompileStatus("idle");
        return;
      }
      setCompileError(e instanceof Error ? e.message : "Something went wrong");
      setCompileStatus("error");
    } finally {
      if (compileAbort.current === ctrl) {
        compileAbort.current = null;
        clearCompileTimer();
      }
    }
  }

  async function handleRun() {
    if (targetActive) await runTargetCompile();
    else await runDefault();
  }

  async function handleSave() {
    const visibleOutput = targetActive ? compiled : output;
    if (!visibleOutput) return;
    const originalInput = targetActive ? lastCompileInput.current : lastOptimizeInput.current;
    setSaving(true);
    try {
      await savePrompt(originalInput, visibleOutput, targetActive ? "target-aware-optimizer" : "optimizer");
      if (!isMounted.current) return;
      setSaved(true);
      toast.success("Saved to library");
    } catch (e) {
      if (!isMounted.current) return;
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      if (isMounted.current) setSaving(false);
    }
  }

  const compileRunning = compileStatus === "streaming";
  const running = isRunning || compileRunning;
  const activeOutput = targetActive ? compiled : output;
  const activeStatus = targetActive ? compileStatus : status;
  const activeError = targetActive ? compileError : error;
  const secs = Math.round((compileRunning ? compileElapsedMs : elapsedMs) / 1000);
  const outputLabel = targetActive
    ? `Compiled prompt${compiledChars ? ` (${formatChars(compiledChars)} chars)` : ""}`
    : "Optimized prompt";

  return (
    <div className="mx-auto w-full max-w-3xl">
      <h1 className="text-3xl font-semibold tracking-tight">Prompt Optimizer</h1>
      <p className="mt-1.5 text-[15px] text-muted-foreground">
        Use local Gemma to sharpen a prompt, or compile it for a specific target model.
      </p>

      <VoiceTextarea
        className="mt-6"
        rows={6}
        value={input}
        placeholder="Paste a rough prompt here..."
        onValueChange={setInput}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && input.trim() && !running) {
            e.preventDefault();
            handleRun();
          }
        }}
        disabled={running}
      />

      <div className="mt-3 rounded-lg border border-border bg-card/40">
        <button
          type="button"
          className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm"
          aria-expanded={advancedOpen}
          aria-label={target ? `Optimize for a specific model: ${target.label}` : "Optimize for a specific model"}
          onClick={() => setAdvancedOpen((open) => !open)}
        >
          <span className="flex min-w-0 items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="truncate">Optimize for a specific model</span>
            {target && <Badge variant="secondary">{target.label}</Badge>}
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${advancedOpen ? "rotate-180" : ""}`} />
        </button>

        {advancedOpen && (
          <div className="border-t border-border px-3 py-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Provider">
              {PROVIDERS.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={running}
                  aria-pressed={provider === p}
                  onClick={() => chooseProvider(p)}
                  className={`rounded-md border px-3 py-1.5 text-sm transition-colors disabled:opacity-50 ${toggleClass(provider === p)}`}
                >
                  {PROVIDER_LABELS[p]}
                </button>
              ))}
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-muted-foreground">Model</label>
                <Select
                  value={modelId || NO_MODEL}
                  onValueChange={(value) => seedTarget(value === NO_MODEL ? "" : value)}
                  disabled={running}
                >
                  <SelectTrigger className="mt-1" aria-label="Target model">
                    <SelectValue placeholder="Choose a model" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_MODEL}>No specific target</SelectItem>
                    {models.map((model) => (
                      <SelectItem key={model.id} value={model.id}>
                        {model.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="text-xs font-medium text-muted-foreground">Effort</label>
                <Select value={effortId || NO_EFFORT} onValueChange={setEffortId} disabled={!target || running}>
                  <SelectTrigger className="mt-1" aria-label="Target effort">
                    <SelectValue placeholder="Pick effort" />
                  </SelectTrigger>
                  <SelectContent>
                    {!target && <SelectItem value={NO_EFFORT}>Pick effort</SelectItem>}
                    {(target?.effortModes ?? []).map((mode) => (
                      <SelectItem key={mode.id} value={mode.id}>
                        {mode.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Presets">
              {TARGET_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={!target || running}
                  aria-label={target && !presetId && suggestedPresetId === preset.id ? `${preset.label} suggested` : preset.label}
                  aria-pressed={presetId === preset.id}
                  onClick={() => applyPreset(preset.id)}
                  className={`inline-flex min-h-8 items-center rounded-md border px-2.5 py-1 text-xs transition-colors disabled:opacity-50 ${toggleClass(
                    presetId === preset.id
                  )}`}
                >
                  {preset.label}
                  {target && !presetId && suggestedPresetId === preset.id && (
                    <span className="ml-1 text-[10px] font-medium text-primary">Suggested</span>
                  )}
                </button>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Target toggles">
              {TOGGLE_OPTIONS.map((toggle) => {
                const active = Boolean(toggles[toggle.id]);
                return (
                  <button
                    key={toggle.id}
                    type="button"
                    disabled={!target || running}
                    aria-pressed={active}
                    title={toggle.description}
                    onClick={() => {
                      setToggles((current) => ({ ...current, [toggle.id]: !active }));
                      setSaved(false);
                    }}
                    className={`inline-flex min-h-8 items-center gap-1 rounded-md border px-2.5 py-1 text-xs transition-colors disabled:opacity-50 ${toggleClass(
                      active
                    )}`}
                  >
                    {active && <Check className="h-3 w-3" />}
                    {toggle.label}
                  </button>
                );
              })}
            </div>

            {target && (
              <div className="mt-3 flex items-start justify-between gap-3 rounded-md bg-muted/50 px-3 py-2">
                <p className="min-w-0 text-xs text-muted-foreground">
                  {target.guidance[0]?.rule}
                  {compiledMeta && ` Last run: ${compiledMeta.label} / ${compiledMeta.effortLabel}.`}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 shrink-0 px-2"
                  disabled={running}
                  onClick={() => seedTarget("")}
                >
                  <X className="mr-1 h-3.5 w-3.5" /> Clear
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={handleRun} disabled={running || !input.trim() || (targetActive && !effortId)}>
          {running ? `Running… ${secs}s` : targetActive ? "Compile target prompt" : "Optimize"}
        </Button>
        {targetActive && running && (
          <Button variant="ghost" onClick={() => compileAbort.current?.abort()}>
            <Square className="mr-1 h-4 w-4" /> Stop
          </Button>
        )}
        {!targetActive && running && (
          <Button variant="ghost" onClick={stop}>
            <Square className="mr-1 h-4 w-4" /> Stop
          </Button>
        )}
      </div>

      {activeError && <ErrorAlert className="mt-4" title="Run failed" message={activeError} />}

      <AiOutput
        output={activeOutput}
        status={activeStatus}
        label={outputLabel}
        exportLabel={targetActive ? "Export .md" : "Export"}
        exportFileName={targetActive ? "compiled-prompt.md" : "optimized-prompt.md"}
      />

      {!targetActive && status === "done" && output && (
        <div className="mt-3">
          <RefineRow
            onRefine={(instruction) => {
              setSaved(false);
              refine(instruction);
            }}
            busy={isRunning}
          />
        </div>
      )}

      {activeStatus === "done" && activeOutput && (
        <div className="mt-3">
          <Button variant="outline" onClick={handleSave} disabled={saving || saved}>
            {saved ? "Saved ✓" : saving ? "Saving…" : "Save to library"}
          </Button>
        </div>
      )}
    </div>
  );
}
