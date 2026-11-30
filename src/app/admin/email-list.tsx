"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";

const STALE_TIME = 5 * 60 * 1000;
const EXCLUDED = "hidden, deactivated, and e2e test accounts are excluded.";

// A copyable list of email addresses for an admin page. Comma+space
// separation so the whole box pastes cleanly into Google Calendar's guest
// field.
export function EmailList({
  queryKey,
  queryFn,
  label,
  summary,
  empty,
}: {
  queryKey: readonly unknown[];
  queryFn: () => Promise<string[]>;
  label: string;
  summary: (count: number) => string;
  empty?: string;
}) {
  const emailsQuery = useQuery({ queryKey, queryFn, staleTime: STALE_TIME });
  const [copied, setCopied] = useState(false);

  if (emailsQuery.isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (emailsQuery.isError) return <ErrorText>Couldn't load email addresses.</ErrorText>;
  if (emailsQuery.data.length === 0 && empty) {
    return <p className="text-sm text-muted-foreground">{`${empty} — ${EXCLUDED}`}</p>;
  }

  const list = emailsQuery.data.join(", ");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(list);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API is available in all supported browsers. If a user
      // manages to hit this, the addresses are still in the box — they
      // can select and copy by hand.
    }
  };

  return (
    <div className="flex w-full flex-col gap-2">
      <p className="text-sm text-muted-foreground">{`${summary(emailsQuery.data.length)} — ${EXCLUDED}`}</p>
      <textarea
        readOnly
        value={list}
        rows={5}
        aria-label={label}
        onFocus={(e) => e.currentTarget.select()}
        className="w-full rounded border border-border bg-muted/50 p-3 text-xs"
      />
      <Button size="sm" className="self-start" onClick={copy}>
        {copied ? "Copied" : "Copy all"}
      </Button>
    </div>
  );
}
