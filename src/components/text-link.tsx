import Link from "next/link";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

// A link in running text, at the size of the text around it. Takes external and
// mailto: URLs too, which next/link renders as plain anchors.
export function TextLink({ className, ...props }: ComponentProps<typeof Link>) {
  return <Link className={cn("text-muted-foreground underline hover:text-foreground", className)} {...props} />;
}
