"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { FormStatusLine } from "@/components/form-status-line";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import { readJson } from "@/lib/read-json";
import { useFormStatus } from "@/lib/use-form-status";

export function EmergencyContactForm({ initial }: { initial: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const { status, submitting: disabled, run } = useFormStatus();

  // Adopt the server's value after our own save round-trips through
  // router.refresh() — an effect (not a key-based remount) so the
  // status line survives the refresh instead of flashing away.
  useEffect(() => {
    setValue(initial);
  }, [initial]);

  const handleSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const saved = await run(async () =>
      readJson(
        await apiClient.api.me.$put({ json: { emergencyContact: value.trim() || null } }),
        "Failed to save your emergency contact.",
      ),
    );
    if (saved) router.refresh();
  };

  return (
    <form onSubmit={handleSubmit} className="flex w-full flex-col gap-3">
      <Textarea
        id="emergencyContact"
        aria-label="Emergency contact"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        disabled={disabled}
        rows={3}
        placeholder="Name, relationship, phone number"
      />

      <Button type="submit" disabled={disabled} className="self-start">
        {disabled ? "Saving…" : "Save emergency contact"}
      </Button>

      <FormStatusLine status={status} success="Emergency contact saved." />
    </form>
  );
}
