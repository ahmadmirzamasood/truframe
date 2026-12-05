"use client";

import { Button } from "@zerocanvas/ui/components/button";
import { useState } from "react";

type Action = { action: "pay" | "cancel" | "revoke"; label: string; product?: string };

/** Buttons of the local mock Polar pages: they post to /api/dev/billing, then go back. */
export function MockActions({ actions, back }: { actions: Action[]; back: string }) {
  const [pending, setPending] = useState(false);
  const run = async (a: Action) => {
    setPending(true);
    await fetch("/api/dev/billing", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: a.action, ...(a.product ? { product: a.product } : {}) }),
    });
    window.location.assign(back);
  };
  return (
    <div className="flex flex-wrap gap-2">
      {actions.map((a) => (
        <Button key={a.action} onClick={() => run(a)} disabled={pending}>
          {a.label}
        </Button>
      ))}
    </div>
  );
}
