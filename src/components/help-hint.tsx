"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// A "?" that toggles a help popover; a click, not hover, so touch can reach it.
// `align="right"` suits a trigger near its container's right edge.
export function HelpHint({
  children,
  label = "More information",
  align = "left",
}: {
  children: React.ReactNode;
  label?: string;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="rounded-full border border-border bg-background/90 font-bold"
      >
        ?
      </Button>
      {open && (
        <div
          className={cn(
            "absolute top-full z-50 mt-2 w-64 rounded border border-border bg-background p-3 text-left text-sm text-muted-foreground shadow-md",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}
