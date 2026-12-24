"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { type ComponentProps, useId, useMemo, useState } from "react";

import { Avatar } from "@/components/avatar";
import { Field } from "@/components/field";
import { HelperText } from "@/components/helper-text";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { apiClient } from "@/lib/api";
import type { MemberSummary } from "@/lib/api-types";
import { memberKeywords, memberSearchFilter } from "@/lib/member-search";
import { readJson } from "@/lib/read-json";

const MEMBERS_QUERY_KEY = ["members"] as const;

const fetchMembers = async (): Promise<MemberSummary[]> =>
  (await readJson(await apiClient.api.members.$get(), "members")).members;

export type MemberRef = Pick<MemberSummary, "id" | "displayName">;

export function MemberTypeahead({
  label,
  triggerLabel = "Add a member…",
  selectedLabel,
  selectedIds,
  excludeIds,
  onSelect,
  disabled,
}: {
  label: string;
  triggerLabel?: string;
  // For single-pick flows: the trigger shows the current pick in place of the
  // muted `triggerLabel`.
  selectedLabel?: string | null;
  selectedIds: string[];
  excludeIds?: string[];
  onSelect: (member: MemberSummary) => void;
  disabled?: boolean;
}) {
  const triggerId = useId();
  const [open, setOpen] = useState(false);

  const { data: members, isPending } = useQuery({
    queryKey: MEMBERS_QUERY_KEY,
    queryFn: fetchMembers,
    staleTime: 5 * 60 * 1000,
  });

  const hidden = useMemo(() => new Set([...(excludeIds ?? []), ...selectedIds]), [excludeIds, selectedIds]);
  const visible = useMemo(() => (members ?? []).filter((m) => !hidden.has(m.id)), [members, hidden]);

  return (
    <Field label={label} htmlFor={triggerId} className="gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              id={triggerId}
              type="button"
              variant="primary"
              disabled={disabled}
              className="w-full justify-between"
            >
              {selectedLabel ? (
                <span>{selectedLabel}</span>
              ) : (
                <span className="text-muted-foreground">{triggerLabel}</span>
              )}
              <ChevronDown className="h-4 w-4 opacity-50" />
            </Button>
          }
        />
        <PopoverContent
          align="start"
          className="w-(--anchor-width) p-0"
          style={{ maxHeight: "var(--available-height)" }}
        >
          <Command filter={memberSearchFilter}>
            <CommandInput placeholder="Search members…" />
            <CommandList className="max-h-[min(300px,calc(var(--available-height)-52px))] overflow-y-auto">
              <CommandEmpty>{isPending ? "Loading…" : "No member found."}</CommandEmpty>
              <CommandGroup>
                {visible.map((m) => (
                  <CommandItem
                    key={m.id}
                    value={m.displayName ?? ""}
                    keywords={memberKeywords(m)}
                    onSelect={() => {
                      onSelect(m);
                      // Closing confirms the pick; another is two clicks.
                      setOpen(false);
                    }}
                  >
                    <Avatar name={m.displayName} url={m.avatarUrl} size="6" />
                    <span className="flex flex-col">
                      <span className="text-sm font-semibold">{m.displayName ?? "—"}</span>
                      {m.location && (
                        <HelperText as="span" size="xs">
                          {m.location}
                        </HelperText>
                      )}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </Field>
  );
}

function MemberChip({
  member,
  onRemove,
  disabled,
}: {
  member: MemberRef;
  onRemove: (id: string) => void;
  disabled?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-sm">
      <span>{member.displayName ?? "—"}</span>
      <button
        type="button"
        onClick={() => onRemove(member.id)}
        disabled={disabled}
        className="text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
        aria-label={`Remove ${member.displayName ?? "member"}`}
      >
        ×
      </button>
    </span>
  );
}

// Picks several members: a typeahead, with a removable chip for each one picked.
export function MembersPicker({
  value,
  onChange,
  max = Number.POSITIVE_INFINITY,
  disabled,
  ...typeahead
}: {
  value: MemberRef[];
  onChange: (members: MemberRef[]) => void;
  max?: number;
} & Pick<ComponentProps<typeof MemberTypeahead>, "label" | "triggerLabel" | "excludeIds" | "disabled">) {
  return (
    <div className="flex flex-col gap-2">
      <MemberTypeahead
        {...typeahead}
        selectedIds={value.map((m) => m.id)}
        onSelect={({ id, displayName }) => onChange([...value, { id, displayName }])}
        disabled={disabled || value.length >= max}
      />
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {value.map((member) => (
            <MemberChip
              key={member.id}
              member={member}
              disabled={disabled}
              onRemove={(id) => onChange(value.filter((m) => m.id !== id))}
            />
          ))}
        </div>
      )}
    </div>
  );
}
