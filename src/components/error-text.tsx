import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

// An inline error, announced to screen readers. Renders nothing when there is
// no message. `boxed` sets it apart when it is about a whole panel.
export function ErrorText({
  children,
  boxed = false,
  className,
}: {
  children: ReactNode;
  boxed?: boolean;
  className?: string;
}) {
  if (!children) return null;
  return (
    <p
      role="alert"
      className={cn(
        "text-destructive",
        boxed ? "rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs" : "text-sm",
        className,
      )}
    >
      {children}
    </p>
  );
}
