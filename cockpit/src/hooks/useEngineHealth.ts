"use client";

import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import type { Health } from "@/lib/health";
import { registerEngineActivityRefresh } from "@/lib/engineActivity";

// One shared /api/health poller per page, however many components subscribe
// (the Engine chip mounts twice — desktop aside + mobile top bar — and the
// HealthBanner adds a third on home/settings; before this store each ran its
// own 15s interval). Module-level like useToolHints/usePersisted.
//
// The "Engine reconnected" toast lives HERE, on the store's down→up
// transition, so it fires exactly once no matter how many chips/banners are
// mounted — per-component transition detection would triple it.
const POLL_MS = 15000;

let health: Health | null = null;
let lastRaw = "";
let wasDown = false;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let inflight = false;
// A run edge can fire while the timer poll is in flight; without this flag
// the fresh-residency re-poll would be silently dropped by the dedupe.
let pendingRepoll = false;

function notify() {
  for (const cb of listeners) cb();
}

async function poll(): Promise<void> {
  if (inflight) {
    pendingRepoll = true;
    return;
  }
  inflight = true;
  try {
    // The server route is bounded (~4.5s worst case); the client timeout only
    // guards transport pathology (sleep/wake socket wedge) — without it a hung
    // response would pin `inflight` and freeze the poller for the page's life.
    const res = await fetch("/api/health", {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json()) as Health;
    if (data.ok && wasDown) toast.success("Engine reconnected");
    wasDown = !data.ok;
    const raw = JSON.stringify(data);
    // Only swap the snapshot when the payload actually changed — a fresh
    // object every 15s would re-render every subscriber for nothing.
    if (raw !== lastRaw) {
      lastRaw = raw;
      health = data;
      notify();
    }
  } catch {
    // Offline/dev-server hiccup: keep the last known state; the next tick retries.
  } finally {
    inflight = false;
    if (pendingRepoll) {
      pendingRepoll = false;
      void poll();
    }
  }
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  if (!timer) {
    void poll();
    timer = setInterval(() => void poll(), POLL_MS);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

// Run edges re-poll immediately: fresher residency for the warming decision,
// and an engine that died mid-run surfaces in seconds. Module-level
// registration is safe under SSR — runs never begin on the server.
registerEngineActivityRefresh(() => void poll());

/**
 * The engine's last polled health, or null before the first result lands.
 * Server snapshot is null — the chip renders "Checking…" identically on both
 * sides of hydration.
 */
export function useEngineHealth(): Health | null {
  return useSyncExternalStore(
    subscribe,
    () => health,
    () => null
  );
}

/** Poll now (e.g. right after the user was told to start the engine). */
export function refreshEngineHealth(): void {
  void poll();
}
