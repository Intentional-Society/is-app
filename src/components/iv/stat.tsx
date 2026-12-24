import type { ReactNode } from "react";

import { HelperText } from "@/components/helper-text";
import { cn } from "@/lib/utils";

// A headline figure: what it counts, the figure, and a line about it. The caller
// supplies the card around it.
export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {note && <HelperText size="xs">{note}</HelperText>}
    </>
  );
}

// `part` as a whole percentage of `whole`, from 0 to 100.
export const percentOf = (part: number, whole: number): number =>
  whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0;

export function ProgressBar({
  label,
  percent,
  className,
  barClassName,
}: {
  // What the bar measures, for screen readers.
  label: string;
  percent: number;
  className?: string;
  barClassName?: string;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn("h-2 w-full overflow-hidden rounded-full bg-muted", className)}
    >
      <div className={cn("h-full rounded-full bg-primary", barClassName)} style={{ width: `${percent}%` }} />
    </div>
  );
}
