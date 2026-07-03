"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

export function EnableSmartGuide({ onEnabled }: { onEnabled: () => void }) {
  const [saving, setSaving] = useState(false);

  async function enable() {
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ smartGuideEnabled: true }),
      });
      if (!res.ok) throw new Error();
      onEnabled();
    } catch {
      toast.error("Couldn't turn it on");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-primary" />
        <h1 className="text-2xl font-semibold tracking-tight">Smart Guide</h1>
      </div>
      <p className="text-muted-foreground">
        When a task is bigger than the local model, Smart Guide composes a clear prompt on this
        machine for you to carry to a bigger AI by hand. It is off until you turn it on.
      </p>
      <div className="rounded-lg border border-border bg-card p-4 text-sm">
        <p className="font-medium">What leaves your machine</p>
        <p className="mt-1 text-muted-foreground">
          Only the text you personally copy or download and paste into your own AI account.
        </p>
        <p className="mt-3 font-medium">What never leaves</p>
        <p className="mt-1 text-muted-foreground">
          Nothing is sent by the app. No link is opened for you. Facts you lock in Memory are
          stripped before the prompt is even built, and no answer comes back on its own. Your
          local backups still include locked facts, so a restore keeps them.
        </p>
        <p className="mt-3 font-medium">On macOS</p>
        <p className="mt-1 text-muted-foreground">
          Copied text can sync to your other Apple devices through iCloud, so Download stays the
          default here.
        </p>
      </div>
      <Button onClick={enable} disabled={saving}>
        {saving ? "Turning on…" : "Turn on Smart Guide"}
      </Button>
    </div>
  );
}
