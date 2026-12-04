"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api";
import { readJson } from "@/lib/read-json";

type Status = { kind: "idle" } | { kind: "confirming" } | { kind: "removing" } | { kind: "error"; message: string };

export function RemovePasswordForm({ onRemoved }: { onRemoved?: () => void }) {
  const router = useRouter();
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const handleRemove = async () => {
    setStatus({ kind: "removing" });
    try {
      await readJson(await apiClient.api.me.password.$delete({}), "Failed to remove password.");
      // Re-fetch the server component so `profile.hasPassword` flips to false
      // and this form unmounts — otherwise it stays stuck on "Removing…".
      router.refresh();
      onRemoved?.();
    } catch (err) {
      // fetch rejects with a TypeError when the request got no response.
      const message = err instanceof TypeError ? "Unexpected error. Please try again." : (err as Error).message;
      setStatus({ kind: "error", message });
    }
  };

  if (status.kind === "idle") {
    return (
      <Button variant="ghost" onClick={() => setStatus({ kind: "confirming" })} className="self-start">
        Remove password
      </Button>
    );
  }

  if (status.kind === "confirming") {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">
          You'll only be able to sign in via email link. You can set a new password at any time.
        </p>
        <div className="flex gap-2">
          <Button variant="destructive" onClick={handleRemove} className="self-start">
            Yes, remove password
          </Button>
          <Button variant="ghost" onClick={() => setStatus({ kind: "idle" })} className="self-start">
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  if (status.kind === "removing") {
    return <p className="text-sm text-muted-foreground">Removing password…</p>;
  }

  return <ErrorText>{status.message}</ErrorText>;
}
