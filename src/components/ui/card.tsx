import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "@/lib/utils";

// A bordered surface: a `card` on the page, an `inset` within one, or a `row` in a
// list. `link`
// adds the hover of a card that is a link as a whole; put cardVariants on the
// <Link> itself.
export const cardVariants = cva("border border-border", {
  variants: {
    tone: {
      card: "rounded-xl bg-card p-5",
      inset: "rounded-lg bg-background p-3",
      row: "flex items-center gap-3 rounded p-2 text-sm",
    },
    link: { true: "transition-colors hover:border-primary/40 hover:bg-accent" },
  },
  defaultVariants: { tone: "card" },
});

export function Card({
  as: Tag = "div",
  tone,
  className,
  ...props
}: React.ComponentProps<"div"> &
  Pick<VariantProps<typeof cardVariants>, "tone"> & {
    as?: "div" | "section" | "article" | "main" | "li" | "p";
  }) {
  return <Tag data-slot="card" className={cn(cardVariants({ tone }), className)} {...(props as object)} />;
}
