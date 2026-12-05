"use client";

import type { UsageMeter, UsageStatus } from "@zerocanvas/protocol";
import { Button } from "@zerocanvas/ui/components/button";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiRequestError, billingApi } from "@/lib/api-client";

// UTC: counters reset at midnight UTC, and server and browser must render the same text.
const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });
const number = new Intl.NumberFormat("en");
const CONFIRM_TIMEOUT_MS = 60_000;
/** Top-ups before checkout, kept across the redirect: the webhook may beat the browser back. */
const BEFORE_KEY = "zc-topups-before";
const topupSum = (s: UsageStatus) => s.meters.reduce((n, m) => n + m.topups, 0);

export function formatAmount(n: number, unit: UsageMeter["unit"]): string {
  if (unit === "count") return number.format(n);
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.round(n / 1024)} KB`;
}

const BAR: Record<UsageMeter["level"], string> = {
  ok: "bg-foreground/70",
  warn: "bg-amber-500",
  full: "bg-red-500",
};

function Meter({ m, resetsAt }: { m: UsageMeter; resetsAt: string }) {
  const pct = m.limit ? Math.min(100, (m.used / m.limit) * 100) : 0;
  return (
    <li className="grid gap-2 px-5 py-4" data-testid={`meter-${m.id}`} data-level={m.level}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{m.label}</span>
        <span className="tabular-nums text-muted-foreground">
          {formatAmount(m.used, m.unit)}
          {m.limit !== null ? ` of ${formatAmount(m.limit, m.unit)}` : " · unlimited"}
        </span>
      </div>
      {m.limit !== null ? (
        // The numbers above say the same, so the bar stays out of the accessibility tree.
        <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div className={`h-full rounded-full ${BAR[m.level]}`} style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {m.level === "full"
          ? m.monthly
            ? `Used up. It resets on ${dateFormat.format(new Date(resetsAt))}.`
            : "At the limit. Delete something or upgrade to add more."
          : m.level === "warn"
            ? `Over 80% used${m.monthly ? `; resets on ${dateFormat.format(new Date(resetsAt))}` : ""}.`
            : m.monthly
              ? `Resets on ${dateFormat.format(new Date(resetsAt))}.`
              : "Doesn't reset."}
        {m.topups > 0 ? ` Includes ${formatAmount(m.topups, m.unit)} from top-ups.` : ""}
      </p>
    </li>
  );
}

export function UsagePanel({ initial }: { initial: UsageStatus }) {
  const params = useSearchParams();
  const [status, setStatus] = useState(initial);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<"waiting" | "slow" | "done" | null>(
    params.get("topup") ? "waiting" : null,
  );

  // Back from checkout: the top-up appears when the provider's paid-order webhook arrives.
  useEffect(() => {
    if (confirming !== "waiting") return;
    const stored = Number(sessionStorage.getItem(BEFORE_KEY) ?? Number.NaN);
    const before = Number.isFinite(stored) ? stored : topupSum(initial);
    const started = Date.now();
    const check = (next: UsageStatus) => {
      if (topupSum(next) <= before) return false;
      sessionStorage.removeItem(BEFORE_KEY);
      setConfirming("done");
      return true;
    };
    if (check(initial)) return;
    const timer = setInterval(async () => {
      try {
        const next = await billingApi.usage();
        setStatus(next);
        if (!check(next) && Date.now() - started > CONFIRM_TIMEOUT_MS) setConfirming("slow");
      } catch {
        // Keep polling through a blip.
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [confirming, initial]);

  const buy = async (pack: UsageStatus["topups"][number]["key"]) => {
    setPending(pack);
    setError(null);
    try {
      const { url } = await billingApi.topup(pack);
      sessionStorage.setItem(BEFORE_KEY, String(topupSum(status)));
      window.location.assign(url);
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : "Something went wrong. Try again.");
      setPending(null);
    }
  };

  return (
    <section aria-labelledby="usage-heading" className="grid gap-6">
      <div className="grid gap-1">
        <h1 id="usage-heading" className="text-2xl font-semibold tracking-tight">
          Usage
        </h1>
        <p className="text-sm text-muted-foreground">
          {status.planName} plan. Monthly counters reset on{" "}
          {dateFormat.format(new Date(status.resetsAt))}. When one runs out, that feature stops
          until then; nothing else is affected.
        </p>
      </div>

      {confirming === "waiting" || confirming === "slow" || confirming === "done" ? (
        <div role="status" className="rounded-xl border bg-muted/40 p-4 text-sm">
          {confirming === "waiting"
            ? "Confirming your top-up with Polar… This page updates by itself."
            : confirming === "done"
              ? "Top-up added."
              : "Polar hasn't confirmed the payment yet. Don't pay again: if you were charged, the top-up appears as soon as the confirmation arrives."}
        </div>
      ) : null}

      <ul className="divide-y rounded-xl border">
        {status.meters.map((m) => (
          <Meter key={m.id} m={m} resetsAt={status.resetsAt} />
        ))}
      </ul>

      <div className="grid gap-3 rounded-xl border p-5">
        <h2 className="text-lg font-semibold">Top-up packs</h2>
        <p className="text-sm text-muted-foreground">
          One-off packs add to this month's allowance and don't carry over to the next month.
        </p>
        {status.topups.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {status.topups.map((t) => (
              <div key={t.key} className="grid gap-2 rounded-lg border p-4">
                <div>
                  <p className="text-base font-semibold">{t.label}</p>
                  <p className="text-xs text-muted-foreground">{t.price}, once</p>
                </div>
                <Button onClick={() => buy(t.key)} disabled={pending !== null}>
                  {pending === t.key ? "Opening checkout…" : `Buy for ${t.price}`}
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground" data-testid="topups-note">
            {status.topupsNote}{" "}
            {status.plan === "free" ? (
              <Link className="underline underline-offset-4" href="/settings/billing">
                See plans
              </Link>
            ) : null}
          </p>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
