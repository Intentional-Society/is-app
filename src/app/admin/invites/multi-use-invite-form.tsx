"use client";

import { useEffect, useState } from "react";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { SectionHeading } from "@/components/section-heading";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api";
import { MIN_NOTE_LENGTH } from "@/lib/invite-limits";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// A datetime-local value (local time, minutes) for the given instant.
const toLocalInput = (d: Date): string => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// Creates a multi-use invite (docs/design-invites.md): one link for a whole
// group, with an expiry that defaults to a week out.
export function MultiUseInviteForm({ onCreated }: { onCreated: () => Promise<unknown> }) {
  const [note, setNote] = useState("");
  // Set after mount, so the server render doesn't bake in its own clock and zone.
  const [expires, setExpires] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setExpires((v) => v || toLocalInput(new Date(Date.now() + WEEK_MS)));
  }, []);

  const create = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiClient.api.admin.invites.$post({
        json: { note: note.trim(), expiresAt: new Date(expires).toISOString() },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ? `Couldn't create invite: ${body.error}.` : `Couldn't create invite (${res.status}).`);
        return;
      }
      setNote("");
      setExpires(toLocalInput(new Date(Date.now() + WEEK_MS)));
      await onCreated();
    } catch {
      setError("Network error creating invite.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="multi-use-heading"
      className="flex w-full max-w-xl flex-col gap-3 rounded border border-border p-4"
    >
      <SectionHeading id="multi-use-heading">New multi-use invite</SectionHeading>
      <HelperText>
        One link anyone can use to join until it expires or you revoke it. No relation or recommendations are attached.
      </HelperText>
      <form onSubmit={create} className="flex flex-col gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="multi-use-note">Who is it for? (Shown on the signup page.)</Label>
          <Input
            id="multi-use-note"
            required
            minLength={MIN_NOTE_LENGTH}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            disabled={submitting}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="multi-use-expires">Expires</Label>
          <Input
            id="multi-use-expires"
            type="datetime-local"
            required
            value={expires}
            onChange={(event) => setExpires(event.target.value)}
            disabled={submitting}
          />
        </div>
        <Button type="submit" disabled={submitting || !expires} className="self-start">
          {submitting ? "Creating…" : "Create multi-use invite"}
        </Button>
        <ErrorText className="text-base">{error}</ErrorText>
      </form>
    </section>
  );
}
