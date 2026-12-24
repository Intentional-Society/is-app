import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const headingVariants = cva("font-semibold", {
  variants: {
    // `title` names a section of a page. `label` is the quieter uppercase style
    // for a panel's or list's heading.
    variant: {
      title: "text-lg",
      label: "text-base uppercase tracking-wide text-muted-foreground",
    },
  },
  defaultVariants: { variant: "title" },
});

// Every heading below a page's h1. Pick `as` for the outline and `variant` for
// the look.
export function SectionHeading({
  as: Tag = "h2",
  variant,
  className,
  ...props
}: { as?: "h2" | "h3" | "h4" } & ComponentProps<"h2"> & VariantProps<typeof headingVariants>) {
  return <Tag className={cn(headingVariants({ variant }), className)} {...props} />;
}
