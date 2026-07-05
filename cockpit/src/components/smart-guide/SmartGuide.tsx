"use client";

import { useEffect, useState } from "react";

import { EnableSmartGuide } from "./EnableSmartGuide";
import { SmartGuideComposer } from "./SmartGuideComposer";
import {
  SMART_GUIDE_TASK_KEY,
  readSmartGuideHandoff,
  type SmartGuideHandoff,
} from "@/lib/resultBar";
import { refreshSmartGuideFlag, useSmartGuideFlag } from "@/hooks/useSmartGuideFlag";

export function SmartGuide() {
  const enabled = useSmartGuideFlag();
  const [handoff, setHandoff] = useState<SmartGuideHandoff | null>(null);

  // Consume-and-clear the result-bar handoff REGARDLESS of the enabled state:
  // if the enable gate (or a stale-ON flag cache) swallowed the navigation,
  // the key must not sit in sessionStorage to pop into the task box days
  // later, out of context. Remove-then-set keeps it Strict-Mode-safe.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(SMART_GUIDE_TASK_KEY);
      if (raw !== null) {
        sessionStorage.removeItem(SMART_GUIDE_TASK_KEY);
        const parsed = readSmartGuideHandoff(raw);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time external handoff consume
        if (parsed) setHandoff(parsed);
      }
    } catch {
      /* storage disabled */
    }
  }, []);

  if (enabled === null) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!enabled) return <EnableSmartGuide onEnabled={refreshSmartGuideFlag} />;
  // Keyed remount when the handoff lands after first paint (module-cached
  // flag → composer can mount before the consume effect runs), so the
  // useState(initialTask) initializer re-runs — no set-state-in-effect.
  return (
    <SmartGuideComposer
      key={handoff ? "handoff" : "blank"}
      initialTask={handoff?.text}
      initialSource={handoff?.source}
    />
  );
}
