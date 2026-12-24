import Link from "next/link";

import type { IVMemberRole } from "@/lib/iv/types";
import type { IVWidgetProps } from "@/lib/iv/widgets";
import { memberHref } from "@/lib/member-href";
import { cn } from "@/lib/utils";

const ROLE_LABELS: Record<IVMemberRole, string> = {
  owner: "Owner",
  co_host: "Co-Host",
  member: "Member",
  contributor: "Contributor",
};

const ROLE_BADGE_CLASS: Record<IVMemberRole, string> = {
  owner: "border-primary/40 bg-primary/10 text-primary",
  co_host: "border-border bg-accent text-accent-foreground",
  member: "border-border bg-muted text-muted-foreground",
  contributor: "border-border bg-muted/60 text-muted-foreground",
};

export function MembersRosterWidget({ widget, context }: IVWidgetProps<"members_roster">) {
  const members = context.entity?.members ?? [];
  if (members.length === 0) {
    return <p className="text-sm text-muted-foreground">No hosts or contributors assigned yet.</p>;
  }

  const showRoles = widget.config.showRoles ?? true;

  return (
    <ul className="flex flex-wrap gap-2">
      {members.map((m) => (
        <li key={m.id}>
          <Link
            href={memberHref(m)}
            className="inline-flex items-center gap-2 rounded-full border border-border bg-background px-3 py-1 text-sm transition-colors hover:border-primary/40 hover:bg-accent"
          >
            <span className="font-medium text-foreground">{m.displayName ?? "IS Member"}</span>
            {showRoles ? (
              <span
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none",
                  ROLE_BADGE_CLASS[m.role],
                )}
              >
                {ROLE_LABELS[m.role]}
              </span>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
