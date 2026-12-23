import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

// Small form and display pieces shared by the mixer admin screens.

// A native select styled like Input.
export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-8 min-w-0 rounded-lg border border-input bg-transparent px-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

const BADGE_TONES = {
  neutral: "bg-muted text-muted-foreground",
  good: "bg-success text-success-foreground",
  bad: "bg-destructive text-white",
} as const;

export function Badge({ tone = "neutral", children }: { tone?: keyof typeof BADGE_TONES; children: ReactNode }) {
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide whitespace-nowrap",
        BADGE_TONES[tone],
      )}
    >
      {children}
    </span>
  );
}

export const SECTION_HEADING = "text-base font-semibold uppercase tracking-wide text-muted-foreground";

// The fairness flag as an admin reads it.
export const FLAG_LABELS = { never: "Never matched", below_average: "Below average" } as const;
