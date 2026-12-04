import Link from "next/link";

import { LocalTime } from "@/components/local-time";
import type { IVWidgetProps } from "@/lib/iv/widgets";

function isSafeHttpUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function MeetingsListWidget({ widget, context }: IVWidgetProps<"meetings_list">) {
  const all = context.entity?.sessions ?? context.sessions ?? [];
  const maxItems = widget.config.maxItems ?? 4;
  const items = all.slice(0, maxItems);

  if (items.length === 0) {
    return (
      <div className="flex flex-col gap-2 text-sm text-muted-foreground">
        <p>No sessions linked yet.</p>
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
          <li key={s.id} className="flex flex-col gap-1 rounded-lg border border-border bg-background p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-medium text-foreground">{s.title}</span>
              <span className="text-xs text-muted-foreground">
                <LocalTime iso={s.startsAt} withTime />
              </span>
            </div>
            {s.description ? <p className="text-xs text-muted-foreground">{s.description}</p> : null}
            {s.host?.displayName || s.miroBoardUrl || s.sharedNotesUrl || s.locationOrUrl ? (
              <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
                {s.host?.displayName ? <span>Host: {s.host.displayName}</span> : null}
                {isSafeHttpUrl(s.locationOrUrl) ? (
                  <a
                    href={s.locationOrUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-foreground"
                  >
                    Meeting link ↗
                  </a>
                ) : null}
                {isSafeHttpUrl(s.miroBoardUrl) ? (
                  <a
                    href={s.miroBoardUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-foreground"
                  >
                    Miro ↗
                  </a>
                ) : null}
                {isSafeHttpUrl(s.sharedNotesUrl) ? (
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
          </li>
        ))}
      </ul>
      <Link href="/iv/meetings" className="text-xs text-muted-foreground underline hover:text-foreground">
        Open Meetings &amp; Decision Log →
      </Link>
    </div>
  );
}
