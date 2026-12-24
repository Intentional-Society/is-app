"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { Avatar } from "@/components/avatar";
import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { RelationValueButton } from "@/components/relation-value-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { apiClient } from "@/lib/api";
import { readJson } from "@/lib/read-json";
import {
  RELATION_REMOVE_LABEL,
  RELATION_VALUE_VISIBILITY_NOTE,
  RELATION_VALUES,
  type RelationValue,
} from "@/lib/relation-value";

import { refreshRelations, showNewRelation } from "./query-keys";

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
  // Called once a relation is saved. A caller that passes it also calls
  // showNewRelation, when its animation ends.
  onRelated?: (relateeId: string) => void;
};

export function RelatingDialog({ target, onClose, onRelated }: Props) {
  const queryClient = useQueryClient();
  const popup = useRef<HTMLDivElement>(null);
  const mutation = useMutation({
    mutationFn: async ({ relateeId, value }: { relateeId: string; value: RelationValue }) =>
      readJson(
        await apiClient.api.relations.value[":relateeId"].$put({ param: { relateeId }, json: { value } }),
        "relations/value",
      ),
    onSuccess: (_data, { relateeId }) => {
      if (onRelated) onRelated(relateeId);
      else showNewRelation(queryClient, relateeId);
    },
  });

  // "No relationship".
  const removeMutation = useMutation({
    mutationFn: async ({ relateeId }: { relateeId: string }) =>
      readJson(await apiClient.api.relations.value[":relateeId"].$delete({ param: { relateeId } }), "relations/value"),
    onSettled: () => void refreshRelations(queryClient),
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
    mutation.mutate({ relateeId: target.id, value }, { onSuccess: close });
  };

  const remove = () => {
    if (!target || busy) return;
    // Not onRelated(): the tour waits for an added person.
    removeMutation.mutate({ relateeId: target.id }, { onSuccess: close });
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
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) close();
      }}
    >
      <DialogContent
        ref={popup}
        // The first button removes the relationship without asking.
        initialFocus={popup}
        className="block p-5 sm:max-w-md"
        aria-describedby={
          target?.hintAttribution ? "relating-attribution relating-instruction" : "relating-instruction"
        }
      >
        <div className="flex items-center gap-2 pr-8">
          <Avatar name={target?.displayName ?? null} url={target?.avatarUrl ?? null} size="8" />
          <DialogTitle className="leading-normal">
            Who is <span className="font-semibold">{target?.displayName ?? "this member"}</span> to you?
          </DialogTitle>
        </div>
        {target?.hintAttribution && (
          <HelperText id="relating-attribution" className="mt-1">
            ({target.hintAttribution})
          </HelperText>
        )}
        <HelperText id="relating-instruction" className="mt-1">
          On a scale of 1-to-4, please estimate how deep <em className="italic">you</em> feel your relationship is.
        </HelperText>

        <HelperText size="xs" className="mt-3">
          Keyboard shortcuts: Number keys {target?.currentValue != null ? "0" : "1"} through 4, or Esc to cancel
        </HelperText>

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
              pending={mutation.isPending && mutation.variables.value === value}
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

        <HelperText size="xs" className="mt-3">
          Notes: {RELATION_VALUE_VISIBILITY_NOTE}
        </HelperText>
      </DialogContent>
    </Dialog>
  );
}
