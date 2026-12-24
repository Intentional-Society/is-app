"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/avatar";
import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { QueryView } from "@/components/query-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/api";
import type { AdminMember } from "@/lib/api-types";
import { readJson } from "@/lib/read-json";

const QUERY_KEY = ["admin", "members"] as const;
const STALE_TIME = 5 * 60 * 1000;

const fetchMembers = async (): Promise<AdminMember[]> =>
  (await readJson(await apiClient.api.admin.members.$get(), "admin/members")).members;

export function MembersAdminPanel({ currentUserId }: { currentUserId: string }) {
  const membersQuery = useQuery({ queryKey: QUERY_KEY, queryFn: fetchMembers, staleTime: STALE_TIME });

  return (
    <QueryView query={membersQuery} error="Couldn't load members.">
      {(members) => (
        <ul className="flex flex-col gap-2">
          {members.map((member) => (
            <MemberRow key={member.id} member={member} isSelf={member.id === currentUserId} />
          ))}
        </ul>
      )}
    </QueryView>
  );
}

function MemberRow({ member, isSelf }: { member: AdminMember; isSelf: boolean }) {
  const queryClient = useQueryClient();
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  const [confirming, setConfirming] = useState(false);
  const [confirmText, setConfirmText] = useState("");

  const adminMutation = useMutation({
    mutationFn: async (isAdmin: boolean) => {
      const res = await apiClient.api.admin.members[":id"].admin.$patch({
        param: { id: member.id },
        json: { isAdmin },
      });
      return readJson(res, `Something went wrong (${res.status}).`, {
        self_demotion: "You cannot remove your own admin status.",
        last_admin: "Cannot remove the last admin.",
      });
    },
    onSuccess,
  });
  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiClient.api.admin.members[":id"].$delete({ param: { id: member.id } });
      return readJson(res, `Something went wrong (${res.status}).`, {
        self_delete: "You can't delete your own account here — use deactivate.",
        is_admin: "Remove this member's admin access before deleting.",
      });
    },
    onSuccess,
  });
  const isSaving = adminMutation.isPending;
  const isDeleting = deleteMutation.isPending;

  // Type-to-confirm phrase: the display name, or "DELETE" for the rare
  // unnamed (mid-onboarding) member whose name can't be typed.
  const confirmPhrase = member.displayName?.trim() || "DELETE";
  const confirmMatches = confirmText.trim() === confirmPhrase;

  const cancelConfirm = () => {
    setConfirming(false);
    setConfirmText("");
  };

  return (
    <li className="flex flex-col gap-3 rounded border border-border p-3">
      <div className="flex items-center gap-3">
        <Avatar name={member.displayName} url={member.avatarUrl} sizes="32px" size="8" className="font-medium" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium">{member.displayName ?? "(unnamed)"}</span>
          {member.location && <HelperText as="span">{member.location}</HelperText>}
        </div>
        {member.isAdmin && <ShieldCheck className="h-4 w-4 shrink-0 text-green-700" aria-label="Admin" />}
        <div className="flex flex-col items-end gap-1">
          {isSelf ? (
            <Button size="sm" disabled title="You cannot remove your own admin access">
              Admin (you)
            </Button>
          ) : member.isAdmin ? (
            <Button variant="destructive" size="sm" disabled={isSaving} onClick={() => adminMutation.mutate(false)}>
              {isSaving ? "Saving…" : "Remove admin"}
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" disabled={isSaving} onClick={() => adminMutation.mutate(true)}>
                {isSaving ? "Saving…" : "Make admin"}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                disabled={confirming || isDeleting}
                onClick={() => setConfirming(true)}
              >
                Delete account
              </Button>
            </div>
          )}
          <ErrorText>{adminMutation.error?.message}</ErrorText>
        </div>
      </div>

      {confirming && (
        <div className="flex flex-col gap-2 rounded border border-destructive/40 bg-destructive/5 p-3">
          <p className="text-sm">
            Permanently delete <span className="font-medium">{member.displayName ?? "this member"}</span>? This removes
            their profile, avatar, all relationships, and program memberships. Invites they sent or redeemed are kept
            but anonymized. This cannot be undone.
          </p>
          <label htmlFor={`confirm-delete-${member.id}`} className="text-sm text-muted-foreground">
            Type <span className="font-medium text-foreground">{confirmPhrase}</span> to confirm
          </label>
          <Input
            id={`confirm-delete-${member.id}`}
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            disabled={isDeleting}
            autoComplete="off"
          />
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" disabled={isDeleting} onClick={cancelConfirm}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={!confirmMatches || isDeleting}
              onClick={() => deleteMutation.mutate()}
            >
              {isDeleting ? "Deleting…" : "Delete account"}
            </Button>
          </div>
          <ErrorText>{deleteMutation.error?.message}</ErrorText>
        </div>
      )}
    </li>
  );
}
