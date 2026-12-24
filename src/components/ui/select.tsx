import type * as React from "react";

import { cn } from "@/lib/utils";

const SIZES = {
  default: "h-8 rounded-lg bg-background px-2.5 text-sm dark:bg-input/30",
  sm: "h-7 rounded-md bg-card px-2 text-xs",
};

// The browser's own select, styled as our inputs. `onValueChange` gives the
// value in the type `value` has, so its options must all be of that
// type. In a plain form that submits itself, leave both out.
export function Select<T extends string>({
  value,
  onValueChange,
  size = "default",
  className,
  ...props
}: Omit<React.ComponentProps<"select">, "value" | "onChange" | "size"> & {
  value?: T;
  onValueChange?: (value: T) => void;
  size?: keyof typeof SIZES;
}) {
  return (
    <select
      data-slot="select"
      value={value}
      onChange={onValueChange && ((e) => onValueChange(e.target.value as T))}
      className={cn(
        "border border-input outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50",
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
}
