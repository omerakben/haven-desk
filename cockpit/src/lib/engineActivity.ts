// Module-level run-activity store for the Engine Weather chip (same idiom as
// useToolHints/usePersisted): the streaming hooks publish begin/first-token/end
// events here, and the chip subscribes via useSyncExternalStore. Pure JS with
// no React import so the vitest node environment can exercise it directly.
//
// Coverage is deliberately not 100%: the streaming hooks (useAiTool, wizard,
// refine) and the QA pipeline's model calls publish here; short one-shot calls
// (quick-add, palette ask) don't — their sub-second busy state isn't worth the
// wiring, and the chip exists for the long waits.

export type EngineActivityPhase = "idle" | "waiting" | "streaming";

/**
 * Which configured model a run targets. Health's residency probe is per-role,
 * so a QA run on a cold 12B qaModel reads "Warming up" even while the default
 * chat model sits resident (the review's MED-2: without attribution the chip
 * said "Thinking" through the app's longest cold load).
 */
export type EngineRunKind = "chat" | "qa" | "vision";

export type EngineActivitySnapshot = {
  phase: EngineActivityPhase;
  /** Epoch ms of the displayed run's start; null when idle. */
  startedAt: number | null;
  /** The displayed run's model role; null when idle. */
  kind: EngineRunKind | null;
};

type Run = { phase: "waiting" | "streaming"; startedAt: number; kind: EngineRunKind };

const runs = new Map<number, Run>();
const listeners = new Set<() => void>();
let nextId = 1;

const IDLE: EngineActivitySnapshot = { phase: "idle", startedAt: null, kind: null };
// Cached so getSnapshot is referentially stable between mutations —
// useSyncExternalStore re-renders (and can loop) on every new reference.
let snapshot: EngineActivitySnapshot = IDLE;

// The health store registers a re-poll here (avoids a lib → hook import cycle;
// in the node test env nothing registers and the edges are no-ops). Fired on
// begin (fresher residency for the warming decision) and end (an engine that
// died mid-run shows up in seconds, not at the next 15s tick).
let onRunEdge: (() => void) | null = null;

export function registerEngineActivityRefresh(fn: () => void): void {
  onRunEdge = fn;
}

function recompute() {
  // The earliest still-active run is the one the chip narrates: it has been
  // waiting the longest, so its state is the most honest summary.
  let earliest: Run | null = null;
  for (const run of runs.values()) {
    if (!earliest || run.startedAt < earliest.startedAt) earliest = run;
  }
  snapshot = earliest
    ? { phase: earliest.phase, startedAt: earliest.startedAt, kind: earliest.kind }
    : IDLE;
  for (const cb of listeners) cb();
}

/**
 * A model request left the client. Pass the same start epoch the caller uses
 * for its own "Running… 12s" text so both timers render the same integer.
 * Returns the id to close the run with.
 */
export function beginEngineRun(
  startedAt: number = Date.now(),
  kind: EngineRunKind = "chat"
): number {
  const id = nextId++;
  runs.set(id, { phase: "waiting", startedAt, kind });
  recompute();
  onRunEdge?.();
  return id;
}

/** First streamed chunk arrived — the model is loaded and generating. */
export function markEngineFirstToken(id: number): void {
  const run = runs.get(id);
  if (!run || run.phase === "streaming") return;
  run.phase = "streaming";
  recompute();
}

/** The run finished, errored, or was aborted — all three end the activity. */
export function endEngineRun(id: number): void {
  if (!runs.delete(id)) return;
  recompute();
  onRunEdge?.();
}

/**
 * Wrap a one-shot model call (no stream, so no first-token event). The 15s
 * residency poll flips a long one-shot from "Warming up" to "Thinking" once
 * the model is resident — the poll plays the first-token role here.
 */
export function trackEngineCall<T>(promise: Promise<T>, kind: EngineRunKind = "chat"): Promise<T> {
  const id = beginEngineRun(Date.now(), kind);
  return promise.finally(() => endEngineRun(id));
}

export function getEngineActivity(): EngineActivitySnapshot {
  return snapshot;
}

export function subscribeEngineActivity(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** SSR snapshot: the server never has a run in flight. */
export function getServerEngineActivity(): EngineActivitySnapshot {
  return IDLE;
}

// Test-only seam — the store is module-level, so tests reset it between cases.
export function __resetEngineActivityForTest(): void {
  runs.clear();
  listeners.clear();
  nextId = 1;
  snapshot = IDLE;
  onRunEdge = null;
}
