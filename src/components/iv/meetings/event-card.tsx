import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { FormStatusLine } from "@/components/form-status-line";
import { HelperText } from "@/components/helper-text";
import { CommentsThread } from "@/components/iv/comments-thread";
import { SpaceTags } from "@/components/iv/space-tags";
import { LocalTime } from "@/components/local-time";
import { Markdown } from "@/components/markdown";
import { MarkdownEditor } from "@/components/markdown-editor";
import { SectionHeading } from "@/components/section-heading";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { apiClient } from "@/lib/api";
import { EVENT_VISIBILITY_LABELS } from "@/lib/events";
import { isHttpUrl } from "@/lib/guards";
import type { IVEntitySummary, IVEventSummary } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";
import { useFormStatus } from "@/lib/use-form-status";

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
    <a href={value} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "xs" })}>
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
  const { status: saveStatus, submitting: saving, run: runSave } = useFormStatus();
  const { status: publishStatus, submitting: publishing, run: runPublish } = useFormStatus();
  const [publishDocType, setPublishDocType] = useState<"meeting_summary" | "meeting_transcript">("meeting_summary");
  const [publishedSlug, setPublishedSlug] = useState<string | null>(null);

  const meeting = apiClient.api.iv.meetings.events[":id"];
  const param = { id: event.id };

  const handleSaveMinutes = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const saved = await runSave(async () => {
      const res = await meeting.$patch({
        param,
        json: { minutesMarkdown: minutesDraft, recordingUrl: recordingDraft.trim() || null },
      });
      onUpdated((await readJson(res, "Failed to save meeting minutes.")).event);
    });
    if (saved) router.refresh();
  };

  const handlePublishToCommons = async () => {
    setPublishedSlug(null);
    const published = await runPublish(async () => {
      const res = await meeting["publish-to-commons"].$post({
        param,
        json: {
          docType: publishDocType,
          // Without text of our own, the server uses the saved minutes, or the
          // description.
          ...(canEdit && minutesDraft.trim() ? { markdownContent: minutesDraft } : {}),
        },
      });
      const { document } = await readJson(res, "Could not publish to Learning Commons.");
      setPublishedSlug(document.slug);
    });
    if (published) router.refresh();
  };

  return (
    <Card as="article" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <SectionHeading as="h3" variant="card">
              {event.title}
            </SectionHeading>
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
                <SectionHeading as="h4" variant="small">
                  Collaborative Minutes
                </SectionHeading>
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
                <div>
                  <FormStatusLine status={saveStatus} success="Minutes saved." className="text-xs" />
                </div>
                <Button type="submit" variant="secondary" size="sm" disabled={saving}>
                  {saving ? "Saving…" : "Save Minutes"}
                </Button>
              </div>
            </form>
          ) : (
            <Card tone="inset" className="p-4">
              <SectionHeading as="h4" variant="small" className="mb-2">
                Meeting Minutes
              </SectionHeading>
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
                <FormStatusLine status={publishStatus} className="text-xs" />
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
