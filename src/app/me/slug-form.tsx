"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { FormStatusLine } from "@/components/form-status-line";
import { HelperText } from "@/components/helper-text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/api";
import { readJson } from "@/lib/read-json";
import { toSlug } from "@/lib/slug";
import { useFormStatus } from "@/lib/use-form-status";

export function SlugForm({ initialSlug }: { initialSlug: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState(initialSlug ?? "");
  const { status, submitting: disabled, run, fail } = useFormStatus();

  // Adopts a slug changed elsewhere, or by our own save's refresh. An effect,
  // not a keyed remount, so the status line survives.
  useEffect(() => {
    setValue(initialSlug ?? "");
  }, [initialSlug]);

  // Live preview of the server-side normalization, so "Aria Chen!"
  // shows as /members/aria-chen before saving.
  const normalized = toSlug(value);
  const unchanged = normalized === (initialSlug ?? "");

  const handleSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (normalized === "") {
      fail("The URL must contain at least one letter or number.");
      return;
    }
    const saved = await run(async () =>
      readJson(await apiClient.api.me.$put({ json: { slug: normalized } }), "Failed to update your profile URL."),
    );
    if (saved) router.refresh();
  };

  return (
    <form onSubmit={handleSubmit} className="flex w-full flex-col gap-3">
      <Input
        id="profile-slug"
        aria-label="Profile URL"
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        disabled={disabled}
        placeholder="your-name"
        autoComplete="off"
      />
      <HelperText>
        {normalized
          ? `Your profile will live at /members/${normalized}`
          : "Pick the address your profile lives at, e.g. /members/your-name"}
      </HelperText>

      <Button type="submit" disabled={disabled || unchanged} className="self-start">
        {disabled ? "Saving…" : "Update URL"}
      </Button>

      <FormStatusLine status={status} success="Profile URL updated. Links to the old address no longer work." />
    </form>
  );
}
