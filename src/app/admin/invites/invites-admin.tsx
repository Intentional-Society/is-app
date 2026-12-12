"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ConfirmButton } from "@/components/confirm-button";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api";
import type { AdminInvite } from "@/lib/api-types";
import { formatDate, formatDateTime } from "@/lib/format-date";
import { readJson } from "@/lib/read-json";

import { MultiUseInviteForm } from "./multi-use-invite-form";

const QUERY_KEY = ["admin", "invites"] as const;

const fetchInvites = async (): Promise<AdminInvite[]> =>
  (await readJson(await apiClient.api.admin.invites.$get(), "admin/invites")).invites;

// A used invite can't be deleted (docs/design-invites.md); revoke it instead.
const isUsed = (inv: AdminInvite): boolean => inv.status === "redeemed" || inv.referredNames.length > 0;

// The two-step actions a row can offer. Delete is an irreversible hard delete;
// revoke stops further signups.
type RowAction = "delete" | "revoke";

const ACTIONS: Record<
  RowAction,
  { label: string; pendingLabel: string; run: (inv: AdminInvite) => Promise<Response> }
> = {
  delete: {
    label: "Delete",
    pendingLabel: "Deleting…",
    run: (inv) => apiClient.api.admin.invites[":id"].$delete({ param: { id: inv.id } }),
  },
  revoke: {
    label: "Revoke",
    pendingLabel: "Revoking…",
    run: (inv) => apiClient.api.invites[":code"].revoke.$post({ param: { code: inv.code } }),
  },
};

export function InvitesAdmin() {
  const queryClient = useQueryClient();

  // The action that last failed on each invite. Each row's own request records
  // its failure, and the row shows the message until that invite is retried.
  // The updater copies the map, so overlapping rows never overwrite each other.
  const [failures, setFailures] = useState<ReadonlyMap<string, RowAction>>(() => new Map());
  const setFailure = (id: string, action: RowAction | null) =>
    setFailures((prev) => {
      const next = new Map(prev);
      if (action) next.set(id, action);
      else next.delete(id);
      return next;
    });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const invitesQuery = useQuery({ queryKey: QUERY_KEY, queryFn: fetchInvites });
  const refetch = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  const actionMutation = useMutation<void, Error, { inv: AdminInvite; action: RowAction }>({
    mutationFn: async ({ inv, action }) => {
      const res = await ACTIONS[action].run(inv);
      if (!res.ok) throw new Error(`${action} failed (${res.status})`);
    },
    // After a failure too, which usually means the row is stale. Not awaited on
    // failure, so the error shows at once.
    onSettled: (_data, error) => {
      const pending = refetch();
      return error ? undefined : pending;
    },
  });

  const actionButton = (inv: AdminInvite, action: RowAction) => (
    // Two steps guard against a stray click.
    <ConfirmButton
      label={ACTIONS[action].label}
      confirmLabel="Confirm"
      pendingLabel={ACTIONS[action].pendingLabel}
      // Held while the list refetches, so a row whose action failed because the
      // row was out of date isn't offered again before fresh data lands.
      pending={invitesQuery.isFetching}
      onConfirm={() => {
        setFailure(inv.id, null);
        return actionMutation.mutateAsync({ inv, action }).then(
          () => undefined,
          () => setFailure(inv.id, action),
        );
      }}
      size="sm"
      triggerVariant="destructive"
      cancelVariant="ghost"
    />
  );

  const copy = async (inv: AdminInvite) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/signup?code=${inv.code}`);
      setCopiedId(inv.id);
      setTimeout(() => setCopiedId((c) => (c === inv.id ? null : c)), 2000);
    } catch {
      // The code is on the page to copy by hand.
    }
  };

  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <MultiUseInviteForm onCreated={refetch} />
      <div className="flex flex-col gap-2">
        <ErrorText>
          {invitesQuery.isError && invitesQuery.data && "Couldn't refresh invites; the list may be out of date."}
        </ErrorText>
        {invitesQuery.isPending ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : invitesQuery.data === undefined ? (
          <ErrorText>Couldn't load invites.</ErrorText>
        ) : invitesQuery.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">No invites yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {invitesQuery.data.map((inv) => {
              const meta = [
                inv.creatorName ? `from ${inv.creatorName}` : "from (unknown)",
                // A redeemed invite's redeemer may since have been deleted.
                inv.status === "redeemed" ? `redeemed by ${inv.redeemerName ?? "(deleted or unnamed)"}` : null,
                inv.multiUse ? `${inv.referredNames.length} joined` : null,
                formatDate(inv.createdAt),
                inv.status === "active" ? `expires ${formatDateTime(inv.expiresAt)}` : null,
              ].filter(Boolean);

              return (
                <li key={inv.id} className="flex items-start gap-3 rounded border border-border p-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 break-words font-medium">{inv.note}</span>
                      {inv.multiUse && <Badge>multi-use</Badge>}
                      <Badge>{inv.status}</Badge>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {meta.join(" · ")} · <span className="font-mono">{inv.code}</span>
                    </span>
                    {inv.referredNames.length > 0 && (
                      <span className="text-xs text-muted-foreground">
                        {inv.referredNames.map((n) => n ?? "(unnamed)").join(", ")}
                      </span>
                    )}
                    <ErrorText className="text-xs">
                      {failures.has(inv.id) && `Couldn't ${failures.get(inv.id)} this invite. Try again.`}
                    </ErrorText>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {inv.multiUse && inv.status === "active" && (
                      <>
                        <Button size="sm" onClick={() => copy(inv)}>
                          {copiedId === inv.id ? "Copied!" : "Copy link"}
                        </Button>
                        {actionButton(inv, "revoke")}
                      </>
                    )}
                    {!isUsed(inv) && actionButton(inv, "delete")}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
      {children}
    </span>
  );
}
