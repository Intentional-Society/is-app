"use client";

import { type ComponentProps, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

const COPIED_MS = 2000;

// Copies an invite's signup link. Both labels share one grid cell, so the
// button keeps the wider label's width and the row doesn't reflow when it
// swaps. aria-hidden keeps the inactive label out of the button's name.
export function CopyInviteLinkButton({
  code,
  size = "sm",
}: {
  code: string;
  size?: ComponentProps<typeof Button>["size"];
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/signup?code=${code}`);
      setCopied(true);
    } catch {
      // The code is shown beside the button to copy by hand.
    }
  };

  return (
    <Button size={size} onClick={copy}>
      <span className="grid">
        <span aria-hidden={copied} className={`col-start-1 row-start-1 ${copied ? "invisible" : ""}`}>
          Copy link
        </span>
        <span aria-hidden={!copied} className={`col-start-1 row-start-1 ${copied ? "" : "invisible"}`}>
          Copied!
        </span>
      </span>
    </Button>
  );
}
