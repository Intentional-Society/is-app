"use client";

import { useMemo, useState } from "react";

import { HelperText } from "@/components/helper-text";
import { accessLabel } from "@/components/iv/access-select";
import { CreateDecisionDialog } from "@/components/iv/meetings/create-decision-dialog";
import { CreateEventDialog } from "@/components/iv/meetings/create-event-dialog";
import { SpaceTags } from "@/components/iv/space-tags";
import { LocalTime } from "@/components/local-time";
import { SectionHeading } from "@/components/section-heading";
import { Card } from "@/components/ui/card";
import { ORANGE_FEATURE_DEPENDENCIES } from "@/lib/iv/adapters";
import type { IVDecisionSummary, IVEntitySummary, IVEventSummary, IVViewerTier } from "@/lib/iv/types";

import { EventCard } from "./event-card";

export function MeetingsClient({
  initialEvents,
  initialDecisions,
  entities,
  viewer,
  currentUserId,
  renderedAtIso,
}: {
  initialEvents: IVEventSummary[];
  initialDecisions: IVDecisionSummary[];
  entities: IVEntitySummary[];
  viewer: { tier: IVViewerTier; isParticipant: boolean; isIVAdmin: boolean };
  currentUserId: string;
  renderedAtIso: string;
}) {
  const [events, setEvents] = useState<IVEventSummary[]>(initialEvents);
  const [decisions, setDecisions] = useState<IVDecisionSummary[]>(initialDecisions);

  const canContribute = viewer.isParticipant || viewer.isIVAdmin;
  const eventsDep = ORANGE_FEATURE_DEPENDENCIES.find((d) => d.key === "events_calendaring");
  const videoDep = ORANGE_FEATURE_DEPENDENCIES.find((d) => d.key === "video_recordings");

  const eventById = useMemo(() => new Map(events.map((s) => [s.id, s])), [events]);

  const { upcomingEvents, pastEvents } = useMemo(() => {
    const cutoff = new Date(renderedAtIso).getTime();
    const upcoming: IVEventSummary[] = [];
    const past: IVEventSummary[] = [];
    for (const s of events) {
      if (new Date(s.startsAt).getTime() >= cutoff) upcoming.push(s);
      else past.push(s);
    }
    upcoming.sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
    past.sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime());
    return { upcomingEvents: upcoming, pastEvents: past };
  }, [events, renderedAtIso]);

  function handleEventCreated(event: IVEventSummary) {
    setEvents((prev) => [event, ...prev]);
  }

  function handleEventUpdated(updated: IVEventSummary) {
    setEvents((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  }

  function handleDecisionCreated(decision: IVDecisionSummary) {
    setDecisions((prev) => [decision, ...prev]);
  }

  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Meetings &amp; Decision Log</h1>
          <HelperText>
            IV meeting agendas, collaborative minutes, recording links, and cross-tagged governance decisions.
          </HelperText>
        </div>

        {canContribute ? (
          <div className="flex flex-wrap items-center gap-2">
            <CreateEventDialog entities={entities} onCreated={handleEventCreated} />
            <CreateDecisionDialog entities={entities} events={events} onCreated={handleDecisionCreated} />
          </div>
        ) : null}
      </div>

      <section className="rounded-xl border border-dashed border-border bg-card p-4 text-xs text-muted-foreground">
        <p className="font-semibold text-foreground">IS Web (Orange) Adapter Boundaries</p>
        <p className="mt-1">
          <strong>Calendaring:</strong> {eventsDep?.summary}
        </p>
        <p className="mt-1">
          <strong>Video:</strong> {videoDep?.summary}
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <SectionHeading>Upcoming Meetings ({upcomingEvents.length})</SectionHeading>
        {upcomingEvents.length === 0 ? (
          <Card as="p" className="text-sm text-muted-foreground">
            No upcoming meetings scheduled yet.
          </Card>
        ) : (
          <div className="flex flex-col gap-3">
            {upcomingEvents.map((s) => (
              <EventCard
                key={s.id}
                event={s}
                spaces={entities}
                canEdit={viewer.isIVAdmin || s.createdBy?.id === currentUserId}
                canPublish={canContribute}
                onUpdated={handleEventUpdated}
              />
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionHeading>Past Meetings ({pastEvents.length})</SectionHeading>
        {pastEvents.length === 0 ? (
          <Card as="p" className="text-sm text-muted-foreground">
            No past meetings recorded yet.
          </Card>
        ) : (
          <div className="flex flex-col gap-3">
            {pastEvents.map((s) => (
              <EventCard
                key={s.id}
                event={s}
                spaces={entities}
                canEdit={viewer.isIVAdmin || s.createdBy?.id === currentUserId}
                canPublish={canContribute}
                onUpdated={handleEventUpdated}
              />
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionHeading>Decision Log ({decisions.length})</SectionHeading>
        {decisions.length === 0 ? (
          <Card as="p" className="text-sm text-muted-foreground">
            No decisions logged yet.
          </Card>
        ) : (
          <ul className="flex flex-col gap-3">
            {decisions.map((d) => {
              const linkedEvent = d.eventId ? eventById.get(d.eventId) : undefined;
              return (
                <Card as="li" key={d.id} className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium">{d.summary}</p>
                    <HelperText as="span" size="xs">
                      <LocalTime iso={d.decidedAt} />
                    </HelperText>
                  </div>
                  {d.rationale ? <HelperText>{d.rationale}</HelperText> : null}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>Visibility: {accessLabel(d.access, "Members of the tagged spaces")}</span>
                    {d.createdBy?.displayName ? <span>· Logged by {d.createdBy.displayName}</span> : null}
                    {linkedEvent ? <span>· Meeting: {linkedEvent.title}</span> : null}
                  </div>
                  <SpaceTags ids={d.taggedEntityIds} spaces={entities} />
                </Card>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
