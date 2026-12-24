import { ErrorText } from "@/components/error-text";
import type { FormStatus } from "@/lib/use-form-status";
import { cn } from "@/lib/utils";

// The line under a form's button: `success` once it has saved, or what went
// wrong. Both are announced to screen readers.
export function FormStatusLine({
  status,
  success,
  className,
}: {
  status: FormStatus;
  success?: string;
  className?: string;
}) {
  if (status.kind === "success" && success) {
    return (
      <p role="status" className={cn("text-sm text-success", className)}>
        {success}
      </p>
    );
  }
  return <ErrorText className={className}>{status.kind === "error" && status.message}</ErrorText>;
}
