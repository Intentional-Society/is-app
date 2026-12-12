import type { MyInvite } from "@/lib/api-types";

type InviteStatus = MyInvite["status"];

const TONE: Record<InviteStatus, string> = {
  active: "text-success",
  redeemed: "text-primary",
  revoked: "text-muted-foreground",
  expired: "text-muted-foreground",
};

export function InviteStatusBadge({ status }: { status: InviteStatus }) {
  return <span className={`text-sm font-semibold uppercase tracking-wide ${TONE[status]}`}>{status}</span>;
}
