import type { ReactNode } from "react";

import { SectionHeading } from "@/components/section-heading";
import { cn } from "@/lib/utils";

// A bordered box of controls. With a `title` it is a <section> under that
// heading; without one, the heading is elsewhere. `tone="danger"` marks a
// destructive one.
export function Panel({
  title,
  tone = "default",
  children,
}: {
  title?: ReactNode;
  tone?: "default" | "danger";
  children: ReactNode;
}) {
  const Tag = title === undefined ? "div" : "section";
  return (
    <Tag
      className={cn(
        "flex flex-col gap-3 rounded border p-3",
        tone === "danger" ? "border-destructive/40" : "border-border",
      )}
    >
      {title !== undefined && <SectionHeading variant="label">{title}</SectionHeading>}
      {children}
    </Tag>
  );
}
