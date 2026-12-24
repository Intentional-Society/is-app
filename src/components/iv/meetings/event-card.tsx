import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { CommentsThread } from "@/components/iv/comments-thread";
import { SpaceTags } from "@/components/iv/space-tags";
import { LocalTime } from "@/components/local-time";
import { Markdown } from "@/components/markdown";
import { MarkdownEditor } from "@/components/markdown-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { apiClient } from "@/lib/api";
import { EVENT_VISIBILITY_LABELS } from "@/lib/events";
import { isHttpUrl } from "@/lib/guards";
import type { IVEntitySummary, IVEventSummary } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";

// Where the meeting is, or something it produced: a link when it is a web
// address, or else the text as typed.
function Resource({ value, link, text }: { value: string | null; link: string; text: string }) {
  if (!value) return null;
  if (!isHttpUrl(value)) {
    return (
      <span className="rounded-md border border-border bg-background px-2.5 py-1 text-muted-foreground">
        {text}: {value}
      </span>
    );
  }
  return (
    <a
      href={value}
      target="_blank"
      rel="noopener noreferrer"
      className="rounded-md border border-border bg-background px-2.5 py-1 font-medium hover:border-primary/40 hover:bg-accent"
    >
      {link} ↗
    </a>
  );
}

export function EventCard({
  event,
  spaces,
  canEdit,
  canPublish,
  onUpdated,
}: {
  event: IVEventSummary;
  spaces: IVEntitySummary[];
  canEdit: boolean;
  canPublish: boolean;
  onUpdated: (updated: IVEventSummary) => void;
}) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [minutesDraft, setMinutesDraft] = useState(event.minutesMarkdown ?? "");
  const [recordingDraft, setRecordingDraft] = useState(event.recordingUrl ?? "");
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishDocType, setPublishDocType] = useState<"meeting_summary" | "meeting_transcript">("meeting_summary");
  const [publishedSlug, setPublishedSlug] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

  async function handleSaveMinutes(e: React.FormEvent) {
    e.preventDefault();
    setSaveFeedback(null);
    setSaving(true);
    try {
      const data = await readJson(
        await apiClient.api.iv.meetings.events[":id"].$patch({
          param: { id: event.id },
          json: {
            minutesMarkdown: minutesDraft,
            recordingUrl: recordingDraft.trim() || null,
          },
        }),
        "Failed to save meeting minutes.",
      );
      onUpdated(data.event);
      setSaveFeedback("Minutes saved.");
      router.refresh();
    } catch (err) {
      setSaveFeedback(err instanceof Error ? err.message : "Failed to save meeting minutes.");
    } finally {
      setSaving(false);
    }
  }

  async function handlePublishToCommons() {
    setPublishError(null);
    setPublishedSlug(null);
    setPublishing(true);
    try {
      const data = await readJson(
        await apiClient.api.iv.meetings.events[":id"]["publish-to-commons"].$post({
          param: { id: event.id },
          json: {
            docType: publishDocType,
            // Without text of our own, the server uses the saved minutes, or the
            // description.
            ...(canEdit && minutesDraft.trim() ? { markdownContent: minutesDraft } : {}),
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
    <Card as="article" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold">{event.title}</h3>
            <Badge variant="pill" className="text-muted-foreground">
              {EVENT_VISIBILITY_LABELS[event.visibility]}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span>
              <LocalTime iso={event.startsAt} withTime /> – <LocalTime iso={event.endsAt} withTime />
            </span>
            {event.createdBy?.displayName ? <span>Host: {event.createdBy.displayName}</span> : null}
          </div>
        </div>

        <Button type="button" variant="primary" size="sm" onClick={() => setExpanded((prev) => !prev)}>
          {expanded ? "Collapse" : "Details & Minutes"}
        </Button>
      </div>

      {event.description ? <HelperText>{event.description}</HelperText> : null}

      <SpaceTags label="Tagged:" ids={event.taggedEntityIds} spaces={spaces} />

      {!expanded && event.minutesMarkdown ? (
        <Card tone="inset" className="text-sm">
          <Markdown>{event.minutesMarkdown}</Markdown>
        </Card>
      ) : null}

      {expanded ? (
        <div className="flex flex-col gap-4 border-t border-border pt-4">
          <div className="flex flex-wrap gap-3 text-xs">
            <Resource value={event.location} link="Join Meeting Link" text="Location" />
            <Resource value={event.miroBoardUrl} link="Miro Board" text="Miro" />
            <Resource value={event.sharedNotesUrl} link="Shared Notes" text="Notes" />
            <Resource value={event.recordingUrl} link="Video Recording" text="Recording" />
          </div>

          {canEdit ? (
            <form
              className="flex flex-col gap-3 rounded-lg border border-border bg-background p-4"
              onSubmit={handleSaveMinutes}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold">Collaborative Minutes</h4>
                <HelperText as="span" size="xs">
                  Host / Admin editor
                </HelperText>
              </div>

              <MarkdownEditor
                value={minutesDraft}
                onChange={setMinutesDraft}
                ariaLabel={`Minutes for ${event.title}`}
                placeholder="Write collaborative meeting minutes, takeaways, and action items…"
              />

              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`recording-${event.id}`} className="text-xs">
                  Recording URL or Bunny Stream Video ID
                </Label>
                <Input
                  id={`recording-${event.id}`}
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
            <Card tone="inset" className="p-4">
              <h4 className="mb-2 text-sm font-semibold">Meeting Minutes</h4>
              {event.minutesMarkdown ? (
                <div className="text-sm">
                  <Markdown>{event.minutesMarkdown}</Markdown>
                </div>
              ) : (
                <HelperText>No minutes recorded yet.</HelperText>
              )}
            </Card>
          )}

          {canPublish ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border bg-background p-3">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={`publish-type-${event.id}`} className="text-xs font-medium text-muted-foreground">
                  Commons Artifact:
                </label>
                <Select
                  id={`publish-type-${event.id}`}
                  value={publishDocType}
                  onValueChange={setPublishDocType}
                  size="sm"
                >
                  <option value="meeting_summary">Meeting Summary</option>
                  <option value="meeting_transcript">Meeting Transcript</option>
                </Select>
                {publishedSlug ? (
                  <span className="text-xs text-foreground">
                    Published ·{" "}
                    <Link href={`/iv/commons/${publishedSlug}`} className="underline hover:text-primary">
                      View in Learning Commons
                    </Link>
                  </span>
                ) : null}
                <ErrorText className="text-xs">{publishError}</ErrorText>
              </div>

              <Button type="button" variant="primary" size="sm" onClick={handlePublishToCommons} disabled={publishing}>
                {publishing ? "Publishing…" : "Publish to Learning Commons"}
              </Button>
            </div>
          ) : null}

          <CommentsThread targetType="event" targetId={event.id} heading="Meeting Discussion" />
        </div>
      ) : null}
    </Card>
  );
}
