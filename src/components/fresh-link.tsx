"use client";

import Link from "next/link";
import { useRef } from "react";

import { isStale } from "@/lib/live-version";

// replace and scroll are left out: the stale path's full load always adds a
// history entry and resets scroll, so they would hold only while current.
type Props = Omit<React.ComponentProps<typeof Link>, "onNavigate" | "replace" | "scroll">;

// A Link that, once production has moved past this tab's build, navigates with
// a full document load instead, so the click lands on the latest version
// (docs/strategy-deployment.md). Leaving a page by in-app navigation already
// drops its unsaved state, so the full load costs only speed.
export function FreshLink({ onClick, ...props }: Props) {
  // onNavigate carries no URL, so keep the anchor's resolved href from the
  // click that precedes it.
  const clickedHref = useRef<string | null>(null);

  return (
    <Link
      {...props}
      onClick={(e) => {
        clickedHref.current = e.currentTarget.href;
        onClick?.(e);
      }}
      onNavigate={(e) => {
        if (clickedHref.current && isStale()) {
          e.preventDefault();
          window.location.assign(clickedHref.current);
        }
      }}
    />
  );
}
