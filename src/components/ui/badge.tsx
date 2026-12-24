import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "@/lib/utils";

const badgeVariants = cva("", {
  variants: {
    variant: {
      // A short uppercase tag beside a name: "Archived", "multi-use".
      tag: "shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground",
      // An outlined pill: a stage, a role, who can see it.
      pill: "rounded-full border border-border px-2 py-0.5 text-xs",
    },
  },
  defaultVariants: { variant: "tag" },
});

function Badge({ className, variant, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge };
