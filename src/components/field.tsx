import type { ReactNode } from "react";

import { HelperText } from "@/components/helper-text";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

// A form control under its label, with an optional hint. Pass the control's id
// as `htmlFor`. A MarkdownEditor has no labelable control, so it takes its name
// from its own `ariaLabel` and the field goes without `htmlFor`.
export function Field({
  label,
  htmlFor,
  hint,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <HelperText size="xs">{hint}</HelperText>}
    </div>
  );
}
