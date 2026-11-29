"use client";

import { useState } from "react";

import { ConfirmButton } from "@/components/confirm-button";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api";
import type { ButtondownSyncResult } from "@/lib/api-types";

// Two admin-triggered Buttondown sync actions:
//
// - Dry run fires immediately; safe to press any time. Logs a diff
//   without writing. Useful during rollout and as a "what would the
//   cron do right now" check after rollout.
//
// - Write opens a confirm step. Only the confirm click triggers the
//   real run. Design discussion in docs/design-buttondown.md →
//   "Endpoint shape".
//
// The result panel is intentionally minimal — the canonical record is
// in Axiom (filter by message == "buttondown sync"). What's shown
// here is just enough to confirm the call landed.

export function ButtondownSyncButtons() {
  const [pending, setPending] = useState<null | "dry-run" | "write">(null);
  const [result, setResult] = useState<ButtondownSyncResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (mode: "dry-run" | "write") => {
    setError(null);
    setResult(null);
    setPending(mode);
    try {
      const res = await apiClient.api.admin["buttondown-sync"][mode].$post();
      if (!res.ok) throw new Error(`status ${res.status}`);
      setResult(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "request failed");
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={pending !== null}
          focusableWhenDisabled
          onClick={() => run("dry-run")}
        >
          {pending === "dry-run" ? "Running…" : "Sync Buttondown (dry run)"}
        </Button>

        <ConfirmButton
          label="Sync Buttondown (write)"
          confirmLabel="Yes, write to Buttondown"
          pendingLabel="Running…"
          pending={pending !== null}
          onConfirm={() => run("write")}
          size="sm"
          triggerVariant="destructive"
        />
      </div>

      <p className="text-xs text-muted-foreground">
        Both runs log a structured diff to Axiom (filter <code>message == "buttondown sync"</code>). Write actually
        applies the diff; dry-run skips every PATCH/POST.
      </p>

      <ErrorText>{error && `Sync failed: ${error}`}</ErrorText>

      {result && (
        <pre className="rounded border border-border bg-muted/50 p-3 text-xs">{JSON.stringify(result, null, 2)}</pre>
      )}
    </div>
  );
}
