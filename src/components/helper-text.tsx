import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const SIZES = { xs: "text-xs", sm: "text-sm", base: "text-base" } as const;

// Text that supports something else on the page: what a section is for, a hint
// under a field, "Loading…", "Nothing here yet.", a timestamp. `as="span"` puts
// it inside a line.
export function HelperText({
  as: Tag = "p",
  size = "sm",
  className,
  ...props
}: { as?: "p" | "span"; size?: keyof typeof SIZES } & ComponentProps<"p">) {
  return <Tag className={cn(SIZES[size], "text-muted-foreground", className)} {...props} />;
}
