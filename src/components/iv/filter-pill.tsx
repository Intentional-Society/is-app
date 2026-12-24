import Link from "next/link";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const pillClass = (active: boolean, className?: string) =>
  cn(
    "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
    active
      ? "border-primary bg-primary text-primary-foreground"
      : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
    className,
  );

// One choice in a row of filters; `active` says it is applied. A FilterLink
// keeps the filter in the URL.
export function FilterPill({ active, className, ...props }: { active: boolean } & ComponentProps<"button">) {
  return <button type="button" aria-pressed={active} className={pillClass(active, className)} {...props} />;
}

export function FilterLink({ active, className, ...props }: { active: boolean } & ComponentProps<typeof Link>) {
  return <Link aria-current={active ? "true" : undefined} className={pillClass(active, className)} {...props} />;
}
