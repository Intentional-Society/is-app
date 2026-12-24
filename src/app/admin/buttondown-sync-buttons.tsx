"use client";

import { useState } from "react";

import { ConfirmButton } from "@/components/confirm-button";
import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api";
import type { ButtondownSyncResult } from "@/lib/api-types";

// Dry run logs what the cron would do, without writing. Write needs a confirm
// (docs/design-buttondown.md, "Endpoint shape"). The full record is in Axiom
// (message == "buttondown sync"); this shows just enough to confirm the call.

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

      <HelperText size="xs">
        Both runs log a structured diff to Axiom (filter <code>message == "buttondown sync"</code>). Write actually
        applies the diff; dry-run skips every PATCH/POST.
      </HelperText>

      <ErrorText>{error && `Sync failed: ${error}`}</ErrorText>

      {result && (
        <pre className="rounded border border-border bg-muted/50 p-3 text-xs">{JSON.stringify(result, null, 2)}</pre>
      )}
    </div>
  );
}
