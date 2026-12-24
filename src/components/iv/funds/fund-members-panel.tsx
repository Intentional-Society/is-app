import Link from "next/link";
import { useState } from "react";

import { Field } from "@/components/field";
import { FormStatusLine } from "@/components/form-status-line";
import { HelperText } from "@/components/helper-text";
import type { Space } from "@/components/iv/use-space";
import { MemberTypeahead } from "@/components/member-typeahead";
import { SectionHeading } from "@/components/section-heading";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { IV_ROLE_LABELS } from "@/lib/iv/entities";
import { IV_MEMBER_ROLES, type IVMemberRole } from "@/lib/iv/types";
import { memberHref } from "@/lib/member-href";
import { useFormStatus } from "@/lib/use-form-status";

const roleOptions = IV_MEMBER_ROLES.map((role) => (
  <option key={role} value={role}>
    {IV_ROLE_LABELS[role]}
  </option>
));

export function FundMembersPanel({ space: { entity, setMemberRole, removeMember } }: { space: Space }) {
  const [newRole, setNewRole] = useState<IVMemberRole>("co_host");
  const { status, submitting, run } = useFormStatus();
  const ownerCount = entity.members.filter((m) => m.role === "owner").length;

  return (
    <Card as="section" className="flex flex-col gap-4">
      <div>
        <SectionHeading as="h3" variant="card">
          Manage Fund Stewards & Members
        </SectionHeading>
        <HelperText size="xs">
          Owners and co-hosts can edit the Fund charter, layout, and approve Venture proposals.
        </HelperText>
      </div>

      <FormStatusLine status={status} />

      <div className="grid gap-3 sm:grid-cols-[180px_1fr] sm:items-end">
        <Field label="Role" htmlFor="fund-new-member-role" className="gap-2">
          <Select id="fund-new-member-role" value={newRole} onValueChange={setNewRole} className="w-full">
            {roleOptions}
          </Select>
        </Field>
        <MemberTypeahead
          label="Add Member / Co-Host"
          triggerLabel="Search IS members to add…"
          selectedIds={entity.members.map((m) => m.id)}
          disabled={submitting}
          onSelect={(member) => void run(() => setMemberRole(member.id, newRole))}
        />
      </div>

      <ul className="flex flex-col gap-2">
        {entity.members.map((m) => {
          const isLastOwner = m.role === "owner" && ownerCount === 1;
          return (
            <Card
              as="li"
              tone="inset"
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
            >
              <Link href={memberHref(m)} className="text-sm font-medium hover:underline">
                {m.displayName ?? "IS Member"}
              </Link>
              <div className="flex items-center gap-2">
                <Select
                  size="sm"
                  aria-label={`Role for ${m.displayName ?? m.id}`}
                  value={m.role}
                  disabled={submitting || isLastOwner}
                  onValueChange={(role) => void run(() => setMemberRole(m.id, role))}
                >
                  {roleOptions}
                </Select>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={submitting || isLastOwner}
                  onClick={() => void run(() => removeMember(m.id))}
                >
                  Remove
                </Button>
              </div>
            </Card>
          );
        })}
      </ul>
    </Card>
  );
}
