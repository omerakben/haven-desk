"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  getEngineActivity,
  getServerEngineActivity,
  subscribeEngineActivity,
} from "@/lib/engineActivity";
import {
  ENGINE_DOWN_FIX,
  describeEngine,
  residentForRun,
  tierBlurb,
  tierForModel,
  type EngineHealthState,
  type EngineState,
} from "@/lib/engineStatus";
import { PRESET_BY_TAG } from "@/lib/models";
import { useEngineHealth } from "@/hooks/useEngineHealth";

// The Engine Weather chip: an always-present pill that names the engine's
// state in plain language ("Fast · Ready", "Thinking… 6s", "Warming up…",
// "Not running") so a silent spinner or a 40s cold start never reads as
// broken. Tapping expands a panel with a one-line explanation and fix
// guidance; raw model tags, the engine address, and RAM hints live ONLY
// behind the Advanced expander (master plan success measure 7).

const DOT_CLASS: Record<EngineState, string> = {
  checking: "bg-muted-foreground/40",
  ready: "bg-emerald-500",
  thinking: "bg-sky-500 animate-pulse",
  warming: "bg-amber-500 animate-pulse",
  offline: "bg-red-500",
  "needs-setup": "bg-amber-500",
};

const STATE_BLURB: Record<Exclude<EngineState, "ready">, string> = {
  checking: "Looking for the local engine…",
  thinking: "Answering a request right now.",
  warming:
    "Loading the model into memory — the first run after a break can take a while. It speeds up once warm.",
  offline: `${ENGINE_DOWN_FIX}. This chip goes green by itself once it's back.`,
  "needs-setup":
    "The chosen model isn't installed yet. Open Settings → Model to pick an installed one, or pull it below.",
};

export function EngineChip({ className }: { className?: string }) {
  const health = useEngineHealth();
  const activity = useSyncExternalStore(
    subscribeEngineActivity,
    getEngineActivity,
    getServerEngineActivity
  );
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Tick once a second while a run is active so "Thinking… 6s" counts up.
  // No sync setState here (react-hooks/set-state-in-effect): a stale `now`
  // can only LAG startedAt, and the Math.max(0, …) clamp below renders that
  // first second as a clean "Thinking…" until the first tick lands.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (activity.phase === "idle") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [activity.phase]);

  const tier = tierForModel(health?.model);
  // Defensive: a malformed-but-200 payload (broken mock, proxy error body)
  // must read as unknown, not fall through to a green "Ready".
  const healthState: EngineHealthState =
    health == null
      ? "unknown"
      : health.ok === true
        ? "ok"
        : health.reason === "ollama_down" || health.reason === "model_missing"
          ? health.reason
          : "unknown";
  const status = describeEngine({
    health: healthState,
    tier,
    activity: activity.phase,
    elapsedMs: activity.startedAt == null ? 0 : Math.max(0, now - activity.startedAt),
    // Attributed per-role when the run declared a kind (QA on a cold 12B
    // qaModel reads Warming up even while the chat model sits resident).
    modelLoaded: health?.ok
      ? residentForRun(activity.kind, health.residency, health.loaded)
      : undefined,
  });

  const preset = health
    ? (PRESET_BY_TAG[health.model] ?? PRESET_BY_TAG[health.model?.replace(/:latest$/, "") ?? ""])
    : undefined;
  const blurb = status.state === "ready" ? tierBlurb(tier) : STATE_BLURB[status.state];

  return (
    <DropdownMenu onOpenChange={(open) => !open && setAdvancedOpen(false)}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Engine status"
          className={cn(
            "flex min-h-8 items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground shadow-sm transition-colors hover:bg-accent",
            className
          )}
        >
          <span
            aria-hidden
            className={cn("h-2 w-2 shrink-0 rounded-full", DOT_CLASS[status.state])}
          />
          <span className="truncate">{status.label}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 p-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <span aria-hidden className={cn("h-2 w-2 rounded-full", DOT_CLASS[status.state])} />
          {status.label}
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{blurb}</p>

        {health && !health.ok && health.reason === "model_missing" ? (
          <p className="mt-2 rounded-md bg-muted px-2 py-1.5 font-mono text-[11px] text-muted-foreground">
            ollama pull {health.model}
          </p>
        ) : null}

        {/* A real DropdownMenuItem so arrow keys + Enter reach it (plain
            buttons inside role="menu" are skipped by Radix's keyboard nav);
            preventDefault keeps the panel open on toggle. */}
        <DropdownMenuItem
          onSelect={(e) => {
            e.preventDefault();
            setAdvancedOpen((v) => !v);
          }}
          className="mt-2.5 min-h-8 gap-1 px-0 text-xs font-medium text-muted-foreground"
        >
          {advancedOpen ? (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          )}
          Advanced
        </DropdownMenuItem>
        {advancedOpen ? (
          <dl className="mt-1.5 space-y-1 text-xs text-muted-foreground">
            <div className="flex justify-between gap-2">
              <dt>Model</dt>
              <dd className="truncate font-mono">{health?.model ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Engine</dt>
              <dd className="truncate font-mono">{health?.baseUrl ?? "—"}</dd>
            </div>
            {preset ? (
              <div className="flex justify-between gap-2">
                <dt>Memory when loaded</dt>
                <dd>{preset.ramHint}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}

        <p className="mt-2.5 border-t border-border pt-2 text-[11px] text-muted-foreground">
          Powered by local Gemma — runs privately on this machine.
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
