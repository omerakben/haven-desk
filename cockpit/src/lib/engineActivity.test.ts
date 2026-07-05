import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  __resetEngineActivityForTest,
  beginEngineRun,
  endEngineRun,
  getEngineActivity,
  markEngineFirstToken,
  registerEngineActivityRefresh,
  subscribeEngineActivity,
  trackEngineCall,
} from "./engineActivity";

beforeEach(() => {
  __resetEngineActivityForTest();
});

describe("engineActivity store", () => {
  it("starts idle", () => {
    expect(getEngineActivity()).toEqual({ phase: "idle", startedAt: null, kind: null });
  });

  it("tracks a run through waiting → streaming → idle", () => {
    const id = beginEngineRun();
    const afterBegin = getEngineActivity();
    expect(afterBegin.phase).toBe("waiting");
    expect(typeof afterBegin.startedAt).toBe("number");

    markEngineFirstToken(id);
    expect(getEngineActivity().phase).toBe("streaming");

    endEngineRun(id);
    expect(getEngineActivity()).toEqual({ phase: "idle", startedAt: null, kind: null });
  });

  it("uses the caller's start epoch so chip and per-tool timers agree", () => {
    const startedAt = 1_700_000_000_000;
    const id = beginEngineRun(startedAt);
    expect(getEngineActivity().startedAt).toBe(startedAt);
    endEngineRun(id);
  });

  it("carries the run's model role for per-role residency attribution", () => {
    const id = beginEngineRun(1000, "qa");
    expect(getEngineActivity().kind).toBe("qa");
    endEngineRun(id);
    const chat = beginEngineRun(1000);
    expect(getEngineActivity().kind).toBe("chat");
    endEngineRun(chat);
  });

  it("surfaces the earliest active run when several overlap", () => {
    const a = beginEngineRun(1000);
    const b = beginEngineRun(2000);
    markEngineFirstToken(b);
    // A is older and still waiting — it wins the display.
    expect(getEngineActivity().phase).toBe("waiting");

    endEngineRun(a);
    expect(getEngineActivity().phase).toBe("streaming");

    endEngineRun(b);
    expect(getEngineActivity().phase).toBe("idle");
  });

  it("ignores first-token/end calls for unknown run ids", () => {
    expect(() => markEngineFirstToken(999)).not.toThrow();
    expect(() => endEngineRun(999)).not.toThrow();
    expect(getEngineActivity().phase).toBe("idle");
  });

  it("returns a referentially stable snapshot between mutations", () => {
    // useSyncExternalStore requires getSnapshot to be stable or it loops.
    const first = getEngineActivity();
    expect(getEngineActivity()).toBe(first);
    const id = beginEngineRun();
    const busy = getEngineActivity();
    expect(getEngineActivity()).toBe(busy);
    endEngineRun(id);
  });

  it("notifies subscribers on every phase change and stops after unsubscribe", () => {
    const spy = vi.fn();
    const unsubscribe = subscribeEngineActivity(spy);
    const id = beginEngineRun();
    markEngineFirstToken(id);
    endEngineRun(id);
    expect(spy).toHaveBeenCalledTimes(3);

    unsubscribe();
    beginEngineRun();
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("fires the registered refresh callback on begin and end, not first token", () => {
    // The health store registers here so run edges re-poll /api/health —
    // fresher residency for the warming decision, and an engine that died
    // mid-run shows up in seconds instead of at the next 15s tick.
    const refresh = vi.fn();
    registerEngineActivityRefresh(refresh);
    const id = beginEngineRun();
    expect(refresh).toHaveBeenCalledTimes(1);
    markEngineFirstToken(id);
    expect(refresh).toHaveBeenCalledTimes(1);
    endEngineRun(id);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  describe("trackEngineCall", () => {
    it("wraps a one-shot promise as waiting → idle on success", async () => {
      let resolve!: (v: string) => void;
      const p = trackEngineCall(new Promise<string>((r) => (resolve = r)), "qa");
      expect(getEngineActivity().phase).toBe("waiting");
      expect(getEngineActivity().kind).toBe("qa");
      resolve("done");
      await expect(p).resolves.toBe("done");
      expect(getEngineActivity().phase).toBe("idle");
    });

    it("ends the run and rethrows on failure", async () => {
      const boom = new Error("boom");
      const p = trackEngineCall(Promise.reject(boom));
      await expect(p).rejects.toBe(boom);
      expect(getEngineActivity().phase).toBe("idle");
    });
  });
});
