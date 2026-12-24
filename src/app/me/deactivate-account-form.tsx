"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/api";
import { readJson } from "@/lib/read-json";

const CONFIRM_WORD = "DEACTIVATE";

type Props = { isDeactivated: boolean };

export function DeactivateAccountForm({ isDeactivated }: Props) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The refresh re-renders the page in the new state, so busy stays set on
  // success.
  const submit = async (action: "deactivate" | "reactivate") => {
    setBusy(true);
    setError(null);
    try {
      await readJson(await apiClient.api.me[action].$post({}), `Failed to ${action} account.`);
      router.refresh();
    } catch (err) {
      // fetch rejects with a TypeError when the request got no response.
      setError(err instanceof TypeError ? "Unexpected error. Please try again." : (err as Error).message);
      setBusy(false);
    }
  };

  if (isDeactivated) {
    return (
      <div className="flex flex-col gap-3">
        <HelperText>Your account is currently deactivated.</HelperText>
        <ErrorText>{error}</ErrorText>
        <Button variant="secondary" disabled={busy} onClick={() => submit("reactivate")}>
          {busy ? "Reactivating…" : "Reactivate account"}
        </Button>
      </div>
    );
  }

  if (!confirming) {
    return (
      <Button variant="destructive" onClick={() => setConfirming(true)}>
        Deactivate account
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <HelperText>Are you sure? You can reactivate your account here at any time.</HelperText>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="deactivate-confirm" className="text-sm text-muted-foreground">
          Type <span className="font-mono font-semibold text-foreground">{CONFIRM_WORD}</span> to confirm
        </label>
        <Input
          id="deactivate-confirm"
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          disabled={busy}
          placeholder={CONFIRM_WORD}
          autoComplete="off"
        />
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-3">
        <Button
          variant="destructive"
          disabled={busy || confirmText !== CONFIRM_WORD}
          onClick={() => submit("deactivate")}
        >
          {busy ? "Deactivating…" : "Yes, deactivate my account"}
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setConfirming(false);
            setConfirmText("");
          }}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
