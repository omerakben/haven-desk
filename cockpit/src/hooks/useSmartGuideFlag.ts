"use client";

import { useSyncExternalStore } from "react";

// Module-level store for the Smart Guide enabled flag (useToolHints idiom):
// one lean GET per page however many result bars mount. The lean branch on
// the settings route skips getEffectiveConfig + checkHealth — the full GET
// probes the engine, which every everyday page must NOT pay for a flag read.
let flag: boolean | null = null;
let fetched = false;
let fetching: Promise<void> | null = null;
const listeners = new Set<() => void>();

// Guards a stale response from clobbering a fresher one after refresh()
// (the useToolHints generation-counter pattern).
let generation = 0;

function notify() {
  for (const cb of listeners) cb();
}

function fetchFlag(): Promise<void> {
  if (fetching) return fetching;
  const gen = ++generation;
  fetching = fetch("/api/settings?lean=1", {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { smartGuideEnabled?: boolean } | null) => {
      if (gen !== generation) return;
      flag = d ? Boolean(d.smartGuideEnabled) : false;
    })
    .catch(() => {
      if (gen !== generation) return;
      flag = false; // unknown reads as off — the button simply doesn't render
    })
    .finally(() => {
      if (gen !== generation) return;
      fetched = true;
      fetching = null;
      notify();
    });
  return fetching;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!fetched) fetchFlag();
  return () => {
    listeners.delete(cb);
  };
}

/** true/false once known; null before the first read resolves (SSR renders null). */
export function useSmartGuideFlag(): boolean | null {
  return useSyncExternalStore(
    subscribe,
    () => flag,
    () => null
  );
}

/** Re-read after the flag changes (Enable screen, Settings off-switch). */
export function refreshSmartGuideFlag(): void {
  fetched = false;
  fetching = null;
  void fetchFlag();
}
