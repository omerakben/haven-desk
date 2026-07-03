"use client";

import { useEffect, useState } from "react";

import { EnableSmartGuide } from "./EnableSmartGuide";
import { SmartGuideComposer } from "./SmartGuideComposer";

export function SmartGuide() {
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d: { smartGuideEnabled?: boolean }) => {
        if (active) setEnabled(Boolean(d.smartGuideEnabled));
      })
      .catch(() => {
        if (active) setEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (enabled === null) return <p className="text-sm text-muted-foreground">Loading…</p>;
  return enabled ? <SmartGuideComposer /> : <EnableSmartGuide onEnabled={() => setEnabled(true)} />;
}
