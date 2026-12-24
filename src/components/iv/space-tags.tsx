import Link from "next/link";
import type { ReactNode } from "react";

import { HelperText } from "@/components/helper-text";
import { Badge } from "@/components/ui/badge";
import { ivEntityHref } from "@/lib/iv/entities";
import type { IVEntitySummary } from "@/lib/iv/types";
import { cn } from "@/lib/utils";

// Links to the spaces something is tagged with. Leaves out any the viewer can't
// see, which `spaces` doesn't include.
export function SpaceTags({
  ids,
  spaces,
  label,
  className,
}: {
  ids: readonly string[];
  spaces: readonly IVEntitySummary[];
  label?: ReactNode;
  className?: string;
}) {
  const tagged = ids.flatMap((id) => spaces.filter((space) => space.id === id));
  if (tagged.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {label && (
        <HelperText as="span" size="xs">
          {label}
        </HelperText>
      )}
      {tagged.map((space) =>
        // An organization has no page of its own.
        space.entityType === "org" ? (
          <Badge key={space.id} variant="pill" className="bg-background text-muted-foreground">
            {space.title}
          </Badge>
        ) : (
          <Link
            key={space.id}
            href={ivEntityHref(space)}
            className="rounded-full border border-border bg-background px-2 py-0.5 text-xs hover:border-primary/40 hover:bg-accent"
          >
            {space.title}
          </Link>
        ),
      )}
    </div>
  );
}
