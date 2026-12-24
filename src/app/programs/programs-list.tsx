"use client";

import type { UrlObject } from "node:url";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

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
import { useIdSet } from "@/lib/use-id-set";

import { joinProgram, leaveProgram } from "./membership";

type ListState = { kind: "loading" } | { kind: "loaded"; programs: Program[] } | { kind: "error"; message: string };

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

async function fetchPrograms(): Promise<ListState> {
  try {
    const res = await apiClient.api.programs.$get();
    if (!res.ok) return { kind: "error", message: `Failed to load programs (${res.status}).` };
    const body = await res.json();
    return { kind: "loaded", programs: body.programs };
  } catch {
    return { kind: "error", message: "Network error loading programs." };
  }
}
function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex items-center gap-3">
      <ErrorText>{message}</ErrorText>
      <Button type="button" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}
export function ProgramsList() {
  const [state, setState] = useState<ListState>({ kind: "loading" });
  // Programs with a join or leave in flight, tracked per card so one card's
  // action never unlocks another card that is still mid-request.
  const [pendingIds, setPending] = useIdSet();
  const [actionError, setActionError] = useState<string | null>(null);
  // Why the last fetch failed, until a later one succeeds.
  const [loadError, setLoadError] = useState<string | null>(null);
  // Only the newest fetch may set state. A join or leave on another card can
  // start a second fetch before the first returns, and a slow older response
  // landing last would otherwise roll the list back to a stale snapshot.
  const latestRequest = useRef<Promise<void>>(Promise.resolve());
  const reload = useCallback(async () => {
    const request: Promise<void> = fetchPrograms().then((next) => {
      if (request !== latestRequest.current) return;
      setLoadError(next.kind === "error" ? next.message : null);
      // Once programs have loaded, a failed refetch must not replace them: a
      // dropped connection would wipe the list along with the message explaining
      // it. Keep the last good programs; `loadError` reports the failure.
      setState((prev) => (next.kind === "error" && prev.kind === "loaded" ? prev : next));
    });
    latestRequest.current = request;
    // A superseded fetch changes nothing, so its caller must wait for the
    // newest one: the data that reflects its action is in that response.
    let waited: Promise<void>;
    do {
      waited = latestRequest.current;
      await waited;
    } while (waited !== latestRequest.current);
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  // Join and leave hold their pending id until `reload` resolves, so a card
  // never re-enables its button over membership data the action just made stale.
  const act = async (programId: string, action: (id: string) => Promise<unknown>) => {
    setPending(programId, true);
    setActionError(null);
    try {
      await action(programId);
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      // Whatever happened to the request, the server's state may have changed.
      await reload();
      setPending(programId, false);
    }
  };

  if (state.kind === "loading") return <HelperText>Loading programs…</HelperText>;
  if (state.kind === "error") return <LoadError message={state.message} onRetry={() => void reload()} />;
  if (state.programs.length === 0) return <HelperText>No programs available yet.</HelperText>;

  return (
    <div className="flex w-full max-w-5xl flex-col gap-4">
      <ErrorText>{actionError}</ErrorText>
      {loadError && <LoadError message={loadError} onRetry={() => void reload()} />}
      <ul className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {state.programs.map((program) => (
          <ProgramCard
            key={program.id}
            program={program}
            onJoin={(id) => act(id, joinProgram)}
            onLeave={(id) => act(id, leaveProgram)}
            pending={pendingIds.has(program.id)}
          />
        ))}
      </ul>
    </div>
  );
}
