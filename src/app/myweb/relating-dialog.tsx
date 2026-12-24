"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useEffect, useState } from "react";

import { Avatar } from "@/components/avatar";
import { ErrorText } from "@/components/error-text";
import { RelationValueButton } from "@/components/relation-value-button";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api";
import type { RelationCandidatesFeed } from "@/lib/api-types";
import { readJson } from "@/lib/read-json";
import {
  RELATION_REMOVE_LABEL,
  RELATION_VALUE_VISIBILITY_NOTE,
  RELATION_VALUES,
  type RelationValue,
} from "@/lib/relation-value";

import {
  RELATION_CANDIDATES_QUERY_KEY,
  RELATION_MINI_MAPS_QUERY_KEY,
  RELATION_SUBGRAPH_QUERY_KEY,
  relationValueQueryKey,
} from "./query-keys";

export type RelatingTarget = {
  id: string;
  displayName: string | null;
  avatarUrl?: string | null;
  hintAttribution?: string | null;
  currentValue?: RelationValue | null;
};

type Props = {
  target: RelatingTarget | null;
  onClose: () => void;
  // After a relation commits.
  onRelated?: (relateeId: string) => void;
  // The caller drops the card and invalidates the feed and graph itself, at the
  // end of its fly animation.
  deferGraphCommit?: boolean;
};

export function RelatingDialog({ target, onClose, onRelated, deferGraphCommit }: Props) {
  const queryClient = useQueryClient();
  const [pendingValue, setPendingValue] = useState<RelationValue | null>(null);

  // What a member's profile shows: the relation, and the map of the path to them.
  const refreshProfile = (relateeId: string) => {
    queryClient.invalidateQueries({ queryKey: relationValueQueryKey(relateeId) });
    queryClient.invalidateQueries({ queryKey: RELATION_MINI_MAPS_QUERY_KEY });
  };

  const mutation = useMutation({
    mutationFn: async ({ relateeId, value }: { relateeId: string; value: RelationValue }) =>
      readJson(
        await apiClient.api.relations.value[":relateeId"].$put({ param: { relateeId }, json: { value } }),
        "relations/value",
      ),
    // Drops the card optimistically; onError rolls back.
    onMutate: async ({ relateeId }) => {
      if (deferGraphCommit) return undefined;
      await queryClient.cancelQueries({ queryKey: RELATION_CANDIDATES_QUERY_KEY });
      const previous = queryClient.getQueryData<RelationCandidatesFeed>(RELATION_CANDIDATES_QUERY_KEY);
      if (previous) {
        queryClient.setQueryData<RelationCandidatesFeed>(RELATION_CANDIDATES_QUERY_KEY, {
          suggestions: previous.suggestions.filter((c) => c.id !== relateeId),
          otherMembers: previous.otherMembers.filter((c) => c.id !== relateeId),
        });
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(RELATION_CANDIDATES_QUERY_KEY, ctx.previous);
      }
    },
    onSettled: (_data, _err, { relateeId }) => {
      // Relating can reveal new candidates, such as the relatee's connections.
      if (!deferGraphCommit) {
        queryClient.invalidateQueries({ queryKey: RELATION_CANDIDATES_QUERY_KEY });
        queryClient.invalidateQueries({ queryKey: RELATION_SUBGRAPH_QUERY_KEY });
      }
      refreshProfile(relateeId);
    },
  });

  // "No relationship". A related member isn't in the feed, so there's nothing
  // to drop optimistically.
  const removeMutation = useMutation({
    mutationFn: async ({ relateeId }: { relateeId: string }) =>
      readJson(await apiClient.api.relations.value[":relateeId"].$delete({ param: { relateeId } }), "relations/value"),
    onSettled: (_data, _err, { relateeId }) => {
      queryClient.invalidateQueries({ queryKey: RELATION_CANDIDATES_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: RELATION_SUBGRAPH_QUERY_KEY });
      refreshProfile(relateeId);
    },
  });

  const busy = mutation.isPending || removeMutation.isPending;

  // The callers keep one dialog mounted and swap its target, so a failure has to
  // be cleared or it would greet the next member.
  const close = () => {
    mutation.reset();
    removeMutation.reset();
    onClose();
  };

  const relate = (value: RelationValue) => {
    if (!target || busy) return;
    const relateeId = target.id;
    setPendingValue(value);
    mutation.mutate(
      { relateeId, value },
      {
        onSuccess: () => {
          setPendingValue(null);
          close();
          onRelated?.(relateeId);
        },
        onError: () => {
          setPendingValue(null);
        },
      },
    );
  };

  const remove = () => {
    if (!target || busy) return;
    removeMutation.mutate(
      { relateeId: target.id },
      {
        // Not onRelated(): the tour waits for an added person.
        onSuccess: close,
      },
    );
  };

  // 0–4 shortcuts, skipped when a text field has focus. Re-attached each render
  // to avoid stale closures.
  useEffect(() => {
    if (!target) return;
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) {
        return;
      }
      // Ctrl+1 and Cmd+1 switch browser tabs.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Like the button, only when there's a relationship to remove.
      if (e.key === "0" && target.currentValue != null) {
        e.preventDefault();
        remove();
        return;
      }
      const n = Number.parseInt(e.key, 10);
      if (n >= 1 && n <= 4) {
        e.preventDefault();
        relate(n as RelationValue);
      }
    };
    window.addEventListener("keydown", handler);
    return () => {
      window.removeEventListener("keydown", handler);
    };
  });

  const open = target !== null;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20 data-ending-style:opacity-0 data-starting-style:opacity-0 transition-opacity duration-150" />
        <Dialog.Popup
          className="fixed top-1/2 left-1/2 z-50 w-[90vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded border border-border bg-popover p-5 text-popover-foreground shadow-lg data-ending-style:opacity-0 data-starting-style:opacity-0 transition-opacity duration-150"
          aria-describedby={
            target?.hintAttribution ? "relating-attribution relating-instruction" : "relating-instruction"
          }
        >
          <Dialog.Close
            disabled={busy}
            aria-label="Close"
            className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </Dialog.Close>
          <div className="flex items-center gap-2 pr-8">
            <Avatar
              name={target?.displayName ?? null}
              url={target?.avatarUrl ?? null}
              className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-sm font-semibold text-muted-foreground"
            />
            <Dialog.Title className="font-heading text-base font-medium">
              Who is <span className="font-semibold">{target?.displayName ?? "this member"}</span> to you?
            </Dialog.Title>
          </div>
          {target?.hintAttribution && (
            <p id="relating-attribution" className="mt-1 text-sm text-muted-foreground">
              ({target.hintAttribution})
            </p>
          )}
          <p id="relating-instruction" className="mt-1 text-sm text-muted-foreground">
            On a scale of 1-to-4, please estimate how deep <em className="italic">you</em> feel your relationship is.
          </p>

          <p className="mt-3 text-xs text-muted-foreground">
            Keyboard shortcuts: Number keys {target?.currentValue != null ? "0" : "1"} through 4, or Esc to cancel
          </p>

          <div className="mt-2 flex flex-col gap-2">
            {/* "No Relationship" surfaces only when a relationship already
                exists — the made-by-mistake escape hatch. It deletes the
                row (no `0` is stored), so it makes no sense on a fresh
                suggestion card where there's nothing to remove. */}
            {target?.currentValue != null && (
              <Button
                variant="destructive"
                className="h-auto justify-start gap-3 px-3 py-2 text-left whitespace-normal"
                disabled={busy}
                onClick={remove}
              >
                <span className="text-lg font-bold tabular-nums">0</span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold">{RELATION_REMOVE_LABEL.headline}</span>
                  <span className="text-sm leading-snug text-destructive/70">{RELATION_REMOVE_LABEL.detail}</span>
                </span>
                {removeMutation.isPending && <span className="ml-auto text-sm">…</span>}
              </Button>
            )}
            {RELATION_VALUES.map((value) => (
              <RelationValueButton
                key={value}
                value={value}
                selected={target?.currentValue === value}
                pending={pendingValue === value}
                disabled={busy}
                onClick={() => relate(value)}
              />
            ))}
          </div>

          <ErrorText className="mt-3">
            {removeMutation.isError
              ? "Couldn't remove the relationship. Click again to retry."
              : mutation.isError && "Couldn't save the relationship. Click again to retry."}
          </ErrorText>

          <p className="mt-3 text-xs text-muted-foreground">Notes: {RELATION_VALUE_VISIBILITY_NOTE}</p>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
