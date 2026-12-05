"use client";

/** Publish dialog (PRD F20): a temporary link to the site, for feedback and approval. */
import type { TempLinkStatus } from "@zerocanvas/protocol";
import { Button } from "@zerocanvas/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@zerocanvas/ui/components/dialog";
import { Input } from "@zerocanvas/ui/components/input";
import { Label } from "@zerocanvas/ui/components/label";
import { CheckIcon, CopyIcon, ExternalLinkIcon, LoaderCircleIcon } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { PublishHost } from "./host.ts";

const DAYS = [1, 7, 30, 90];
const POLL_MS = 2_000;

export function PublishDialog(props: { publish: PublishHost; onClose: () => void }) {
  const { publish } = props;
  const [status, setStatus] = useState<TempLinkStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const r = await publish.link();
    if (r.ok) setStatus(r);
    else setError(r.message);
  }, [publish]);
  useEffect(() => void load(), [load]);

  const link = status?.link ?? null;
  const building = link?.build.status === "building";
  useEffect(() => {
    if (!building) return;
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [building, load]);

  const run = async (action: () => Promise<{ ok: true } | { ok: false; message: string }>) => {
    setBusy(true);
    setError(null);
    setCopied(false);
    const r = await action();
    if (r.ok) await load();
    else setError(r.message);
    setBusy(false);
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const password = String(form.get("password") ?? "");
    void run(() =>
      publish.publishLink({
        days: Number(form.get("days")),
        review: form.get("review") !== null,
        ...(form.get("noPassword") ? { password: null } : password ? { password } : {}),
      }),
    );
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setError("The link couldn't be copied. Open it and copy its address instead.");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Publish</DialogTitle>
          <DialogDescription>
            Share this site with a temporary link. Search engines don't list it.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p
            role="alert"
            className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        ) : null}
        {status ? (
          <form onSubmit={submit} className="grid gap-4">
            {link ? (
              <section aria-label="Your link" className="grid gap-2 rounded-md border p-3 text-sm">
                {link.live ? (
                  <div className="flex items-center gap-1">
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1 truncate font-medium underline-offset-4 hover:underline"
                    >
                      {link.url.replace(/^https?:\/\//, "")}
                    </a>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={copied ? "Link copied" : "Copy link"}
                      onClick={() => copy(link.url)}
                    >
                      {copied ? <CheckIcon /> : <CopyIcon />}
                    </Button>
                    <Button asChild size="icon-sm" variant="ghost">
                      <a href={link.url} target="_blank" rel="noreferrer" aria-label="Open link">
                        <ExternalLinkIcon />
                      </a>
                    </Button>
                  </div>
                ) : null}
                <output className="text-muted-foreground" aria-live="polite">
                  {building ? (
                    <span className="flex items-center gap-2">
                      <LoaderCircleIcon className="size-4 motion-safe:animate-spin" aria-hidden />
                      {link.live ? "Building the new version…" : "Building your site…"} This takes
                      about a minute.
                    </span>
                  ) : link.build.status === "failed" ? (
                    <span className="text-destructive">{link.build.message}</span>
                  ) : (
                    <>
                      {link.hasPassword ? "Online, with a password" : "Online"} until{" "}
                      {new Date(link.expiresAt).toLocaleDateString(undefined, {
                        dateStyle: "long",
                      })}
                      .
                    </>
                  )}
                </output>
                {link.approved ? (
                  <p className="flex items-center gap-2 font-medium">
                    <CheckIcon className="size-4" aria-hidden />
                    Approved by {link.approved.by} on{" "}
                    {new Date(link.approved.at).toLocaleDateString(undefined, {
                      dateStyle: "long",
                    })}
                  </p>
                ) : null}
              </section>
            ) : null}
            <div className="grid gap-2">
              <Label htmlFor="publish-days">Expires after</Label>
              <select
                id="publish-days"
                name="days"
                defaultValue={Math.min(7, status.plan.maxDays)}
                className="h-9 rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                {DAYS.filter((d) => d <= status.plan.maxDays).map((d) => (
                  <option key={d} value={d}>
                    {d === 1 ? "1 day" : `${d} days`}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="publish-password">Password (optional)</Label>
              <Input
                id="publish-password"
                name="password"
                type="text"
                autoComplete="off"
                minLength={4}
                maxLength={200}
                disabled={!status.plan.password}
                placeholder={link?.hasPassword ? "Keep the current password" : undefined}
                aria-describedby={status.plan.password ? undefined : "publish-password-note"}
              />
              {status.plan.password ? null : (
                <p id="publish-password-note" className="text-xs text-muted-foreground">
                  Passwords are part of Pro.
                </p>
              )}
              {link?.hasPassword ? (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="noPassword" className="size-4" />
                  Remove the password
                </label>
              ) : null}
            </div>
            <div className="grid gap-1">
              <label className="flex items-center gap-2 text-sm font-medium has-disabled:opacity-50">
                <input
                  key={String(link?.review)}
                  type="checkbox"
                  name="review"
                  className="size-4"
                  defaultChecked={link?.review ?? false}
                  disabled={!status.plan.review}
                  aria-describedby={status.plan.review ? undefined : "publish-review-note"}
                />
                Let visitors comment and approve
              </label>
              {status.plan.review ? null : (
                <p id="publish-review-note" className="text-xs text-muted-foreground">
                  Comments from visitors are part of Pro.
                </p>
              )}
            </div>
            <DialogFooter>
              {link ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => run(publish.removeLink)}
                >
                  Take offline
                </Button>
              ) : null}
              <Button type="submit" disabled={busy || building}>
                {link ? "Publish changes" : "Create link"}
              </Button>
            </DialogFooter>
          </form>
        ) : error ? null : (
          <p className="text-sm text-muted-foreground">Loading…</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
