"use client";

import type { UrlObject } from "node:url";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Avatar } from "@/components/avatar";
import { ConfirmButton } from "@/components/confirm-button";
import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { MarkdownInline } from "@/components/markdown";
import { SectionHeading } from "@/components/section-heading";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api";
import type { Program } from "@/lib/api-types";
import { formatDate } from "@/lib/format-date";
import { plural } from "@/lib/plural";
import { readJson } from "@/lib/read-json";
import { useIdSet } from "@/lib/use-id-set";

import { joinProgram, leaveProgram } from "./membership";

function ProgramCard({
  program,
  onJoin,
  onLeave,
  pending,
}: {
  program: Program;
  onJoin: (id: string) => void;
  onLeave: (id: string) => Promise<void>;
  pending: boolean;
}) {
  const cardText = program.blurb ?? program.description ?? "";
  const isOngoing = program.memberCount > 0;
  const isGearingUp = !isOngoing && program.signupsOpen;

  // A dot, pulsing while the program is live or open for signups.
  const [title, ping, dot] = isOngoing
    ? ["Ongoing", "bg-green-400", "bg-green-500"]
    : isGearingUp
      ? ["Gearing up", "bg-amber-400", "bg-amber-500"]
      : ["Ready", null, "bg-muted-foreground/30"];
  const statusBlip = (
    <span className="relative flex h-2 w-2 shrink-0" title={title}>
      {ping && <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${ping}`} />}
      <span className={`relative inline-flex h-2 w-2 rounded-full ${dot}`} />
    </span>
  );

  return (
    <li
      className={`flex flex-col gap-3 rounded-xl bg-card p-5 ${program.joined ? "border border-transparent ring-3 ring-ring/50" : "border border-border"}`}
    >
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          {statusBlip}
          <SectionHeading>
            <Link
              href={{ pathname: `/programs/${program.slug}` } satisfies UrlObject}
              className="hover:underline focus-visible:underline"
            >
              {program.name}
            </Link>
          </SectionHeading>
        </div>
        <HelperText size="xs">
          {plural(program.memberCount, "member")}
          {program.joined && program.joinedAt && <> · Joined {formatDate(program.joinedAt)}</>}
        </HelperText>
      </div>

      {cardText && (
        <MarkdownInline className="font-serif text-sm text-muted-foreground leading-relaxed">{cardText}</MarkdownInline>
      )}

      {/* Facepile and action button are bottom-pinned together so the
          avatar row lands on the same baseline across cards regardless of
          how long each card's blurb runs. */}
      <div className="mt-auto flex flex-col gap-3 pt-2">
        {program.memberAvatars.length > 0 && (
          <div className="flex items-center">
            {program.memberAvatars.map((member, i) => (
              <div
                key={member.id}
                className="relative h-7 w-7 shrink-0 rounded-full border-2 border-card bg-muted"
                style={{ marginLeft: i === 0 ? 0 : "-8px", zIndex: program.memberAvatars.length - i }}
                title={member.displayName ?? undefined}
              >
                <Avatar
                  name={member.displayName}
                  url={member.avatarUrl}
                  sizes="28px"
                  size="6"
                  className="size-full bg-transparent"
                />
              </div>
            ))}
            {program.memberCount > 5 && (
              <HelperText as="span" size="xs" className="ml-1">
                +{program.memberCount - 5}
              </HelperText>
            )}
          </div>
        )}

        {/* Explicit affordance for the detail page — the title is also a
            link, but it doesn't read as one at a glance (#434). */}
        <Link
          href={{ pathname: `/programs/${program.slug}` } satisfies UrlObject}
          className="text-sm font-medium text-foreground hover:underline focus-visible:underline"
        >
          Learn more <span aria-hidden="true">→</span>
        </Link>

        {program.joined ? (
          <div className="flex items-center gap-2">
            <ConfirmButton
              label="Leave program"
              confirmLabel="Yes, leave program"
              pendingLabel="Leaving…"
              pending={pending}
              onConfirm={() => onLeave(program.id)}
              triggerClassName="w-full"
              actionClassName="flex-1"
            />
          </div>
        ) : program.signupsOpen ? (
          <Button
            type="button"
            disabled={pending}
            focusableWhenDisabled
            onClick={() => onJoin(program.id)}
            className="w-full"
          >
            {pending ? "Joining…" : "Join program"}
          </Button>
        ) : (
          // Self-serve join is gated by signupsOpen — an admin can still
          // add a member directly, but the button stays out of reach.
          <Button type="button" disabled className="w-full">
            Signups closed
          </Button>
        )}
      </div>
    </li>
  );
}

export function ProgramsList() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["programs", "list"],
    queryFn: async () => (await readJson(await apiClient.api.programs.$get(), "Failed to load programs.")).programs,
    // The error has its own Retry button.
    retry: false,
  });
  // Programs with a join or leave in flight, tracked per card so one card's
  // action never unlocks another card that is still mid-request.
  const [pendingIds, setPending] = useIdSet();
  const [actionError, setActionError] = useState<string | null>(null);

  // A card stays pending until the list reflects its action. If another card's
  // action supersedes this one's refetch, the wait carries on to the newer one.
  const act = async (programId: string, action: (id: string) => Promise<unknown>) => {
    setPending(programId, true);
    setActionError(null);
    try {
      await action(programId);
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      // Whatever happened to the request, the server's state may have changed.
      await queryClient.invalidateQueries({ queryKey: ["programs"] });
      setPending(programId, false);
    }
  };

  if (query.isPending) return <HelperText>Loading programs…</HelperText>;

  return (
    <div className="flex w-full max-w-5xl flex-col gap-4">
      <ErrorText>{actionError}</ErrorText>
      {query.isError && (
        <div className="flex items-center gap-3">
          <ErrorText>{query.error.message}</ErrorText>
          <Button type="button" size="sm" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {query.data?.length === 0 && <HelperText>No programs available yet.</HelperText>}
      {query.data && (
        <ul className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {query.data.map((program) => (
            <ProgramCard
              key={program.id}
              program={program}
              onJoin={(id) => act(id, joinProgram)}
              onLeave={(id) => act(id, leaveProgram)}
              pending={pendingIds.has(program.id)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
