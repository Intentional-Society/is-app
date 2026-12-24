"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ConfirmButton } from "@/components/confirm-button";
import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { apiClient } from "@/lib/api";
import { readJson } from "@/lib/read-json";

export function RemovePasswordForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setError(null);
    try {
      await readJson(await apiClient.api.me.password.$delete({}), "Failed to remove password.");
      // The profile then says there is no password, and the page drops this form.
      router.refresh();
    } catch (err) {
      // fetch rejects with a TypeError when the request got no response.
      setError(err instanceof TypeError ? "Unexpected error. Please try again." : (err as Error).message);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <HelperText>
        Without a password you'll only be able to sign in via email link. You can set a new one at any time.
      </HelperText>
      <div className="flex gap-2">
        <ConfirmButton
          label="Remove password"
          confirmLabel="Yes, remove password"
          pendingLabel="Removing password…"
          onConfirm={remove}
          triggerVariant="ghost"
          cancelVariant="ghost"
        />
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
