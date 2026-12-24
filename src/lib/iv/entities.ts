import type { IVAffiliation, IVEntityStage, IVEntityType, IVMemberRole } from "./types";

// How the app names and links to IV's spaces. Organizations have no page of
// their own yet; they open as ventures do.

export const ivEntityHref = ({
  entityType,
  slug,
}: {
  entityType: IVEntityType;
  slug: string;
}): `/iv/funds/${string}` | `/iv/ventures/${string}` =>
  entityType === "fund" ? `/iv/funds/${slug}` : `/iv/ventures/${slug}`;

export const IV_STAGE_LABELS: Record<IVEntityStage, string> = {
  idea: "Idea",
  proposal: "Proposal",
  active: "Active",
  closed: "Closed",
};

export const VENTURE_STAGE_LABELS: Record<IVEntityStage, string> = {
  ...IV_STAGE_LABELS,
  proposal: "Proposal (Seeking Funding)",
};

export const AFFILIATION_LABELS: Record<IVAffiliation, string> = {
  internal_iv: "Internal IV",
  external_peripheral: "External / Peripheral",
};

export const IV_ROLE_LABELS: Record<IVMemberRole, string> = {
  owner: "Owner",
  co_host: "Co-Host",
  member: "Member",
  contributor: "Contributor",
};
