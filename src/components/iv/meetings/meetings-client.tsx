"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { CommentsThread } from "@/components/iv/comments-thread";
import { CreateDecisionDialog } from "@/components/iv/meetings/create-decision-dialog";
import { CreateSessionDialog } from "@/components/iv/meetings/create-session-dialog";
import { LocalTime } from "@/components/local-time";
import { Markdown } from "@/components/markdown";
import { MarkdownEditor } from "@/components/markdown-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api";
import { ORANGE_FEATURE_DEPENDENCIES } from "@/lib/iv/adapters";
import type { IVDecisionSummary, IVEntitySummary, IVSessionSummary, IVViewerTier } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";

function isSafeHttpUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function EntityTagBadge({ entity }: { entity: IVEntitySummary }) {
  if (entity.entityType === "fund") {
    return (
      <Link
        href={`/iv/funds/${entity.slug}`}
        className="rounded-full border border-border bg-background px-2 py-0.5 text-xs hover:border-primary/40 hover:bg-accent"
      >
        {entity.title}
      </Link>
    );
  }
  if (entity.entityType === "venture") {
    return (
      <Link
        href={`/iv/ventures/${entity.slug}`}
        className="rounded-full border border-border bg-background px-2 py-0.5 text-xs hover:border-primary/40 hover:bg-accent"
      >
        {entity.title}
      </Link>
    );
  }
  return (
    <span className="rounded-full border border-border bg-background px-2 py-0.5 text-xs text-muted-foreground">
      {entity.title}
    </span>
  );
}

function SessionCard({
  session,
  entityById,
  canEdit,
  canPublish,
  onUpdated,
}: {
  session: IVSessionSummary;
  entityById: Map<string, IVEntitySummary>;
  canEdit: boolean;
  canPublish: boolean;
  onUpdated: (updated: IVSessionSummary) => void;
}) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [minutesDraft, setMinutesDraft] = useState(session.minutesMarkdown ?? "");
  const [recordingDraft, setRecordingDraft] = useState(session.recordingUrl ?? "");
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishDocType, setPublishDocType] = useState<"meeting_summary" | "meeting_transcript">("meeting_summary");
  const [publishedSlug, setPublishedSlug] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

  const taggedEntities = session.taggedEntityIds
    .map((id) => entityById.get(id))
    .filter((entity): entity is IVEntitySummary => Boolean(entity));

  async function handleSaveMinutes(e: React.FormEvent) {
    e.preventDefault();
    setSaveFeedback(null);
    setSaving(true);
    try {
      const data = await readJson(
        await apiClient.api.iv.meetings.sessions[":id"].$patch({
          param: { id: session.id },
          json: {
            minutesMarkdown: minutesDraft,
            recordingUrl: recordingDraft.trim() || null,
          },
        }),
        "Failed to save session minutes.",
      );
      onUpdated(data.session);
      setSaveFeedback("Minutes saved.");
      router.refresh();
    } catch (err) {
      setSaveFeedback(err instanceof Error ? err.message : "Failed to save session minutes.");
    } finally {
      setSaving(false);
    }
  }

  async function handlePublishToCommons() {
    setPublishError(null);
    setPublishedSlug(null);
    setPublishing(true);
    try {
      const content = canEdit ? minutesDraft : (session.minutesMarkdown ?? session.description ?? "");
      const data = await readJson(
        await apiClient.api.iv.meetings.sessions[":id"]["publish-to-commons"].$post({
          param: { id: session.id },
          json: {
            docType: publishDocType,
            markdownContent: content,
          },
        }),
        "Could not publish to Learning Commons.",
      );
      setPublishedSlug(data.document.slug);
      router.refresh();
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : "Could not publish to Learning Commons.");
    } finally {
      setPublishing(false);
    }
  }

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold">{session.title}</h3>
            <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
              {session.visibility}
            </span>
          </div>
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span>
              <LocalTime iso={session.startsAt} withTime />
              {session.endsAt ? (
                <>
                  {" "}
                  – <LocalTime iso={session.endsAt} withTime />
                </>
              ) : null}
            </span>
            {session.host?.displayName ? <span>Host: {session.host.displayName}</span> : null}
            {session.externalEventId ? <span>Linked IS Event: {session.externalEventId}</span> : null}
          </div>
        </div>

        <Button type="button" variant="primary" size="sm" onClick={() => setExpanded((prev) => !prev)}>
          {expanded ? "Collapse" : "Details & Minutes"}
        </Button>
      </div>

      {session.description ? <p className="text-sm text-muted-foreground">{session.description}</p> : null}

      {taggedEntities.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Tagged:</span>
          {taggedEntities.map((entity) => (
            <EntityTagBadge key={entity.id} entity={entity} />
          ))}
        </div>
      ) : null}

      {!expanded && session.minutesMarkdown ? (
        <div className="rounded-lg border border-border bg-background p-3 text-sm">
          <Markdown>{session.minutesMarkdown}</Markdown>
        </div>
      ) : null}

      {expanded ? (
        <div className="flex flex-col gap-4 border-t border-border pt-4">
          <div className="flex flex-wrap gap-3 text-xs">
            {session.locationOrUrl ? (
              isSafeHttpUrl(session.locationOrUrl) ? (
                <a
                  href={session.locationOrUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-md border border-border bg-background px-2.5 py-1 font-medium hover:border-primary/40 hover:bg-accent"
                >
                  Join Meeting Link ↗
                </a>
              ) : (
                <span className="rounded-md border border-border bg-background px-2.5 py-1 text-muted-foreground">
                  Location: {session.locationOrUrl}
                </span>
              )
            ) : null}

            {session.miroBoardUrl ? (
              isSafeHttpUrl(session.miroBoardUrl) ? (
                <a
                  href={session.miroBoardUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-md border border-border bg-background px-2.5 py-1 font-medium hover:border-primary/40 hover:bg-accent"
                >
                  Miro Board ↗
                </a>
              ) : (
                <span className="rounded-md border border-border bg-background px-2.5 py-1 text-muted-foreground">
                  Miro: {session.miroBoardUrl}
                </span>
              )
            ) : null}

            {session.sharedNotesUrl ? (
              isSafeHttpUrl(session.sharedNotesUrl) ? (
                <a
                  href={session.sharedNotesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-md border border-border bg-background px-2.5 py-1 font-medium hover:border-primary/40 hover:bg-accent"
                >
                  Shared Notes ↗
                </a>
              ) : (
                <span className="rounded-md border border-border bg-background px-2.5 py-1 text-muted-foreground">
                  Notes: {session.sharedNotesUrl}
                </span>
              )
            ) : null}

            {session.recordingUrl ? (
              isSafeHttpUrl(session.recordingUrl) ? (
                <a
                  href={session.recordingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-md border border-border bg-background px-2.5 py-1 font-medium hover:border-primary/40 hover:bg-accent"
                >
                  Video Recording ↗
                </a>
              ) : (
                <span className="rounded-md border border-border bg-background px-2.5 py-1 text-muted-foreground">
                  Recording: {session.recordingUrl}
                </span>
              )
            ) : null}
          </div>

          {canEdit ? (
            <form
              className="flex flex-col gap-3 rounded-lg border border-border bg-background p-4"
              onSubmit={handleSaveMinutes}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold">Collaborative Minutes</h4>
                <span className="text-xs text-muted-foreground">Host / Admin editor</span>
              </div>

              <MarkdownEditor
                value={minutesDraft}
                onChange={setMinutesDraft}
                ariaLabel={`Minutes for ${session.title}`}
                placeholder="Write collaborative session minutes, takeaways, and action items…"
              />

              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`recording-${session.id}`} className="text-xs">
                  Recording URL or Bunny Stream Video ID
                </Label>
                <Input
                  id={`recording-${session.id}`}
                  value={recordingDraft}
                  onChange={(e) => setRecordingDraft(e.target.value)}
                  placeholder="https://... or video ID"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-muted-foreground">{saveFeedback ? <span>{saveFeedback}</span> : null}</div>
                <Button type="submit" variant="secondary" size="sm" disabled={saving}>
                  {saving ? "Saving…" : "Save Minutes"}
                </Button>
              </div>
            </form>
          ) : (
            <div className="rounded-lg border border-border bg-background p-4">
              <h4 className="mb-2 text-sm font-semibold">Session Minutes</h4>
              {session.minutesMarkdown ? (
                <div className="text-sm">
                  <Markdown>{session.minutesMarkdown}</Markdown>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No minutes recorded yet.</p>
              )}
            </div>
          )}

          {canPublish ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border bg-background p-3">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={`publish-type-${session.id}`} className="text-xs font-medium text-muted-foreground">
                  Commons Artifact:
                </label>
                <select
                  id={`publish-type-${session.id}`}
                  value={publishDocType}
                  onChange={(e) => setPublishDocType(e.target.value as "meeting_summary" | "meeting_transcript")}
                  className="h-7 rounded-md border border-input bg-card px-2 text-xs"
                >
                  <option value="meeting_summary">Meeting Summary</option>
                  <option value="meeting_transcript">Meeting Transcript</option>
                </select>
                {publishedSlug ? (
                  <span className="text-xs text-foreground">
                    Published ({publishedSlug}) ·{" "}
                    <Link href="/iv/commons" className="underline hover:text-primary">
                      View in Learning Commons
                    </Link>
                  </span>
                ) : null}
                {publishError ? <span className="text-xs text-destructive">{publishError}</span> : null}
              </div>

              <Button type="button" variant="primary" size="sm" onClick={handlePublishToCommons} disabled={publishing}>
                {publishing ? "Publishing…" : "Publish to Learning Commons"}
              </Button>
            </div>
          ) : null}

          <CommentsThread targetType="session" targetId={session.id} heading="Session Discussion" />
        </div>
      ) : null}
    </article>
  );
}

export function MeetingsClient({
  initialSessions,
  initialDecisions,
  entities,
  viewer,
  currentUserId,
  renderedAtIso,
}: {
  initialSessions: IVSessionSummary[];
  initialDecisions: IVDecisionSummary[];
  entities: IVEntitySummary[];
  viewer: { tier: IVViewerTier; isParticipant: boolean; isIVAdmin: boolean };
  currentUserId: string;
  renderedAtIso: string;
}) {
  const [sessions, setSessions] = useState<IVSessionSummary[]>(initialSessions);
  const [decisions, setDecisions] = useState<IVDecisionSummary[]>(initialDecisions);

  const canContribute = viewer.isParticipant || viewer.isIVAdmin;
  const eventsDep = ORANGE_FEATURE_DEPENDENCIES.find((d) => d.key === "events_calendaring");
  const videoDep = ORANGE_FEATURE_DEPENDENCIES.find((d) => d.key === "video_recordings");

  const entityById = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);
  const sessionById = useMemo(() => new Map(sessions.map((s) => [s.id, s])), [sessions]);

  const { upcomingSessions, pastSessions } = useMemo(() => {
    const cutoff = new Date(renderedAtIso).getTime();
    const upcoming: IVSessionSummary[] = [];
    const past: IVSessionSummary[] = [];
    for (const s of sessions) {
      if (new Date(s.startsAt).getTime() >= cutoff) upcoming.push(s);
      else past.push(s);
    }
    upcoming.sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
    past.sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime());
    return { upcomingSessions: upcoming, pastSessions: past };
  }, [sessions, renderedAtIso]);

  function handleSessionCreated(session: IVSessionSummary) {
    setSessions((prev) => [session, ...prev]);
  }

  function handleSessionUpdated(updated: IVSessionSummary) {
    setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  }

  function handleDecisionCreated(decision: IVDecisionSummary) {
    setDecisions((prev) => [decision, ...prev]);
  }

  return (
    <main className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Meetings, Sessions &amp; Decision Log</h1>
          <p className="text-sm text-muted-foreground">
            IV session agendas, collaborative minutes, recording links, and cross-tagged governance decisions.
          </p>
        </div>

        {canContribute ? (
          <div className="flex flex-wrap items-center gap-2">
            <CreateSessionDialog entities={entities} onCreated={handleSessionCreated} />
            <CreateDecisionDialog entities={entities} sessions={sessions} onCreated={handleDecisionCreated} />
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
        <h2 className="text-lg font-semibold">Upcoming Sessions ({upcomingSessions.length})</h2>
        {upcomingSessions.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
            No upcoming sessions scheduled yet.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {upcomingSessions.map((s) => (
              <SessionCard
                key={s.id}
                session={s}
                entityById={entityById}
                canEdit={viewer.isIVAdmin || s.host?.id === currentUserId}
                canPublish={canContribute}
                onUpdated={handleSessionUpdated}
              />
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Past Sessions ({pastSessions.length})</h2>
        {pastSessions.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
            No past sessions recorded yet.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {pastSessions.map((s) => (
              <SessionCard
                key={s.id}
                session={s}
                entityById={entityById}
                canEdit={viewer.isIVAdmin || s.host?.id === currentUserId}
                canPublish={canContribute}
                onUpdated={handleSessionUpdated}
              />
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Decision Log ({decisions.length})</h2>
        {decisions.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
            No decisions logged yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {decisions.map((d) => {
              const linkedSession = d.sessionId ? sessionById.get(d.sessionId) : undefined;
              const taggedEntities = d.taggedEntityIds
                .map((id) => entityById.get(id))
                .filter((entity): entity is IVEntitySummary => Boolean(entity));

              return (
                <li key={d.id} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium">{d.summary}</p>
                    <span className="text-xs text-muted-foreground">
                      <LocalTime iso={d.decidedAt} />
                    </span>
                  </div>
                  {d.rationale ? <p className="text-sm text-muted-foreground">{d.rationale}</p> : null}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>Visibility: {d.visibility}</span>
                    {d.createdBy?.displayName ? <span>· Logged by {d.createdBy.displayName}</span> : null}
                    {linkedSession ? <span>· Session: {linkedSession.title}</span> : null}
                  </div>
                  {taggedEntities.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {taggedEntities.map((entity) => (
                        <EntityTagBadge key={entity.id} entity={entity} />
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
