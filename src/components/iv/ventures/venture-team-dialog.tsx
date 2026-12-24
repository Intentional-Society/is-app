import { Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { FormStatusLine } from "@/components/form-status-line";
import type { Space } from "@/components/iv/use-space";
import { MemberTypeahead } from "@/components/member-typeahead";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import type { MemberSummary } from "@/lib/api-types";
import { IV_ROLE_LABELS } from "@/lib/iv/entities";
import { IV_MEMBER_ROLES, type IVMemberRole } from "@/lib/iv/types";
import { memberHref } from "@/lib/member-href";
import { useFormStatus } from "@/lib/use-form-status";

const roleOptions = IV_MEMBER_ROLES.map((role) => (
  <option key={role} value={role}>
    {IV_ROLE_LABELS[role]}
  </option>
));

export function VentureTeamDialog({ space: { entity, setMemberRole, removeMember } }: { space: Space }) {
  const [picked, setPicked] = useState<MemberSummary | null>(null);
  const [newRole, setNewRole] = useState<IVMemberRole>("co_host");
  const { status, submitting, run } = useFormStatus();

  const addPicked = async () => {
    if (picked && (await run(() => setMemberRole(picked.id, newRole)))) setPicked(null);
  };

  return (
    <Dialog>
      <DialogTrigger render={<Button type="button" variant="primary" size="sm" />}>
        <Users className="h-3.5 w-3.5" />
        Team ({entity.members.length})
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Manage Venture Team</DialogTitle>
          <DialogDescription>
            Owners and Co-Hosts can edit the venture workspace and propose to Funds.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 py-1">
          <Card tone="inset" className="flex flex-col gap-2">
            <MemberTypeahead
              label="Add Team Member"
              triggerLabel={picked ? undefined : "Select an IS Web member…"}
              selectedLabel={picked?.displayName ?? null}
              selectedIds={[]}
              excludeIds={entity.members.map((m) => m.id)}
              onSelect={setPicked}
              disabled={submitting}
            />
            <div className="flex items-center gap-2">
              <Select
                value={newRole}
                onValueChange={setNewRole}
                aria-label="New member role"
                disabled={submitting}
                className="flex-1"
              >
                {roleOptions}
              </Select>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!picked || submitting}
                onClick={() => void addPicked()}
              >
                Add Member
              </Button>
            </div>
          </Card>

          <ul className="flex flex-col gap-2">
            {entity.members.map((m) => (
              <Card
                as="li"
                tone="inset"
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-sm"
              >
                <Link href={memberHref(m)} className="font-medium hover:underline">
                  {m.displayName ?? "IS Member"}
                </Link>
                <div className="flex items-center gap-2">
                  <Select
                    size="sm"
                    value={m.role}
                    disabled={submitting}
                    aria-label={`Role for ${m.displayName ?? "member"}`}
                    onValueChange={(role) => void run(() => setMemberRole(m.id, role))}
                  >
                    {roleOptions}
                  </Select>
                  <Button
                    type="button"
                    variant="destructive"
                    size="xs"
                    disabled={submitting}
                    onClick={() => void run(() => removeMember(m.id))}
                  >
                    Remove
                  </Button>
                </div>
              </Card>
            ))}
          </ul>
        </div>

        <FormStatusLine status={status} />
        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  );
}
