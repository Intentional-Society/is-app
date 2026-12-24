"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { FormStatusLine } from "@/components/form-status-line";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import { useFormStatus } from "@/lib/use-form-status";

export function ChangePasswordForm() {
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
      // Lets settings offer to remove it. The password is already saved, so a
      // failure here isn't the member's.
      await apiClient.api.me["password-flag"].$post({}).catch(() => undefined);
    });
    if (!saved) return;
    setPassword("");
    setConfirm("");
    router.refresh();
  };

  return (
    <form onSubmit={handleSubmit} className="flex w-full flex-col gap-3">
      <Label htmlFor="new-password">New password</Label>
      <Input
        id="new-password"
        type="password"
        autoComplete="new-password"
        placeholder="At least 8 characters"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        disabled={disabled}
        required
      />

      <Label htmlFor="confirm-password">Confirm new password</Label>
      <Input
        id="confirm-password"
        type="password"
        autoComplete="new-password"
        placeholder="Repeat password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        disabled={disabled}
        required
      />

      <Button type="submit" disabled={disabled} className="mt-1">
        {disabled ? "Saving…" : "Set/update password"}
      </Button>

      <FormStatusLine status={status} success="Password updated." />
    </form>
  );
}
