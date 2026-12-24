"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { FormStatusLine } from "@/components/form-status-line";
import { HelperText } from "@/components/helper-text";
import { CenteredPage } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import { useFormStatus } from "@/lib/use-form-status";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const { status, submitting: disabled, run, fail } = useFormStatus();

  const handleSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (password.length < 8) {
      fail("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      fail("Passwords do not match.");
      return;
    }
    const saved = await run(async () => {
      const { error } = await createClient().auth.updateUser({ password });
      if (error) throw error;
      // Records that the member has a password, so settings can offer to remove it.
      // The password is already saved, so a failure here isn't the member's.
      await apiClient.api.me["password-flag"].$post({}).catch(() => undefined);
    });
    if (saved) setTimeout(() => router.push("/"), 2000);
  };

  if (status.kind === "success") {
    return (
      <CenteredPage className="gap-4">
        <h1 className="text-2xl font-bold">Password updated</h1>
        <p className="text-muted-foreground">Taking you home…</p>
      </CenteredPage>
    );
  }

  return (
    <CenteredPage>
      <div className="flex flex-col items-center gap-1">
        <h1 className="text-2xl font-bold">Set a new password</h1>
        <HelperText size="base">Choose a password for your account.</HelperText>
      </div>

      <form onSubmit={handleSubmit} className="flex w-full max-w-sm flex-col gap-3">
        <Label htmlFor="password">New password</Label>
        <Input
          id="password"
          type="password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={disabled}
          required
        />

        <Label htmlFor="confirm">Confirm password</Label>
        <Input
          id="confirm"
          type="password"
          autoComplete="new-password"
          placeholder="Repeat password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          disabled={disabled}
          required
        />

        <Button type="submit" disabled={disabled} className="mt-1">
          {disabled ? "Saving…" : "Set password"}
        </Button>

        <FormStatusLine status={status} />
      </form>
    </CenteredPage>
  );
}
