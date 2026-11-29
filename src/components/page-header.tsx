import type { ReactNode } from "react";

import { BreadcrumbLink } from "@/components/breadcrumb-link";
import { cn } from "@/lib/utils";

// The title shares a band with the fixed home icon and menu, the breadcrumb at
// the right. Render it first in a `main` with `pt-3`, which levels the title
// with the icons; px-6 keeps it clear of them.
export function PageHeader({
  title,
  hint,
  subtitle,
  right,
  fallback = "/",
  className,
}: {
  title: string;
  /** Rendered beside the h1 (e.g. a HelpHint). */
  hint?: ReactNode;
  /** Hangs under the h1 inside the band (e.g. "Member since 2026"). */
  subtitle?: ReactNode;
  /** Replaces the default breadcrumb (e.g. the admin "← Admin" link). */
  right?: ReactNode;
  /** Breadcrumb fallback route when no nav history exists. */
  fallback?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex w-full items-baseline justify-between px-6", className)}>
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold">{title}</h1>
          {hint}
        </div>
        {subtitle}
      </div>
      {right ?? <BreadcrumbLink fallback={fallback} />}
    </div>
  );
}
