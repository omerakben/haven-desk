"use client";

import { AlertTriangle, CheckCircle2 } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ENGINE_DOWN_FIX, modelMissingFix } from "@/lib/engineStatus";
import type { Health } from "@/lib/health";
import { useEngineHealth } from "@/hooks/useEngineHealth";

export type { Health } from "@/lib/health";

/**
 * Shows a banner when the local engine is unavailable (Ollama down or the
 * model not pulled). Health comes from the shared useEngineHealth store (one
 * poller per page, shared with the Engine chip); the "Engine reconnected"
 * toast lives in that store too, so it fires once app-wide. Pass `initial`
 * from a server component to avoid a first-render flash; pass `showWhenOk`
 * to also confirm readiness.
 */
export function HealthBanner({
  initial,
  showWhenOk = false,
}: {
  initial?: Health;
  showWhenOk?: boolean;
}) {
  const polled = useEngineHealth();
  const health = polled ?? initial ?? null;

  if (!health) return null;

  if (health.ok) {
    if (!showWhenOk) return null;
    return (
      <Alert variant="success">
        <CheckCircle2 className="h-4 w-4" />
        <AlertTitle>Engine ready</AlertTitle>
        <AlertDescription>
          {health.model} via {health.baseUrl}
        </AlertDescription>
      </Alert>
    );
  }

  const isDown = health.reason === "ollama_down";
  return (
    <Alert variant="destructive">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>{isDown ? "Engine offline" : "Model not pulled"}</AlertTitle>
      <AlertDescription>
        {isDown
          ? `${ENGINE_DOWN_FIX} — this clears automatically once it's back.`
          : `${modelMissingFix(health.model)} — this clears once it's ready.`}
      </AlertDescription>
    </Alert>
  );
}
