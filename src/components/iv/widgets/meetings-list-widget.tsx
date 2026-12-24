import Link from "next/link";

import { HelperText } from "@/components/helper-text";
import { LocalTime } from "@/components/local-time";
import { Card } from "@/components/ui/card";
import { isHttpUrl } from "@/lib/guards";
import type { IVWidgetProps } from "@/lib/iv/widgets";

export function MeetingsListWidget({ widget, context }: IVWidgetProps<"meetings_list">) {
  const all = context.entity?.events ?? context.events ?? [];
  const maxItems = widget.config.maxItems ?? 4;
  const items = all.slice(0, maxItems);

  if (items.length === 0) {
    return (
      <div className="flex flex-col gap-2 text-sm text-muted-foreground">
        <p>No meetings linked yet.</p>
        <Link href="/iv/meetings" className="text-xs underline hover:text-foreground">
          Browse all IV meetings →
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2.5">
        {items.map((s) => (
          <Card as="li" tone="inset" key={s.id} className="flex flex-col gap-1">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-medium text-foreground">{s.title}</span>
              <HelperText as="span" size="xs">
                <LocalTime iso={s.startsAt} withTime />
              </HelperText>
            </div>
            {s.description ? <HelperText size="xs">{s.description}</HelperText> : null}
            {s.createdBy?.displayName || s.miroBoardUrl || s.sharedNotesUrl || s.location ? (
              <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
                {s.createdBy?.displayName ? <span>Host: {s.createdBy.displayName}</span> : null}
                {isHttpUrl(s.location) ? (
                  <a
                    href={s.location}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-foreground"
                  >
                    Meeting link ↗
                  </a>
                ) : null}
                {isHttpUrl(s.miroBoardUrl) ? (
                  <a
                    href={s.miroBoardUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-foreground"
                  >
                    Miro ↗
                  </a>
                ) : null}
                {isHttpUrl(s.sharedNotesUrl) ? (
                  <a
                    href={s.sharedNotesUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-foreground"
                  >
                    Notes ↗
                  </a>
                ) : null}
              </div>
            ) : null}
          </Card>
        ))}
      </ul>
      <Link href="/iv/meetings" className="text-xs text-muted-foreground underline hover:text-foreground">
        Open Meetings &amp; Decision Log →
      </Link>
    </div>
  );
}
