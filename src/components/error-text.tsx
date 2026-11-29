import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

// An inline error, announced to screen readers. Renders nothing when there is
// no message.
export function ErrorText({ children, className }: { children: ReactNode; className?: string }) {
  if (!children) return null;
  return (
    <p role="alert" className={cn("text-sm text-destructive", className)}>
      {children}
    </p>
  );
}
