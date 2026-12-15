// Event enums shared by client and server (docs/design-events.md). The
// `events` table's CHECK constraints in src/server/schema.ts list the same values.

export const EVENT_VISIBILITIES = ["invitees", "program", "web", "public"] as const;
export type EventVisibility = (typeof EVENT_VISIBILITIES)[number];

export const EVENT_VISIBILITY_LABELS: Record<EventVisibility, string> = {
  invitees: "Invitees only",
  program: "Program participants",
  web: "All IS Web members",
  public: "Public",
};

export const isEventVisibility = (value: unknown): value is EventVisibility =>
  typeof value === "string" && (EVENT_VISIBILITIES as readonly string[]).includes(value);

// An IANA zone name the runtime knows, e.g. 'America/Los_Angeles'.
export const isValidTimeZone = (value: unknown): value is string => {
  if (typeof value !== "string" || value === "") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};
