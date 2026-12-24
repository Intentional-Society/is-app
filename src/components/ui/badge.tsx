import type * as React from "react";

import { cn } from "@/lib/utils";

// A short uppercase tag beside a name: "Archived", "multi-use".
function Badge({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="badge"
      className={cn(
        "shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export { Badge };
