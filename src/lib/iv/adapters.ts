// Typed adapter contracts for IS Web ("Orange") capabilities that are in
// flight elsewhere in is-app (docs/architecture-iv.md). Keeping these behind
// adapters prevents IV builders from creating duplicate tables or APIs.

export type OrangeAdapterStatus = "built_reused" | "deferred_adapter";

export type ISWebFeatureDependency = {
  key: "wishes" | "events_calendaring" | "video_recordings" | "messaging" | "personal_projects";
  label: string;
  status: OrangeAdapterStatus;
  specPath: string | null;
  ivIntegrationHook: string;
  fallbackRoute: string;
  summary: string;
};

export const ORANGE_FEATURE_DEPENDENCIES: readonly ISWebFeatureDependency[] = [
  {
    key: "wishes",
    label: "Offers & Needs (IS Web Wishes)",
    status: "deferred_adapter",
    specPath: "docs/spec-wishes.md",
    ivIntegrationHook:
      "Read IS Web wishes filtered by active IV program participants; surface in /iv/offers & dashboard widget.",
    fallbackRoute: "/intentions",
    summary:
      "Core IS Web team is building /wishes and the Profile Wishes tab (#656). IV will bind to it rather than creating an OfferOrNeed table.",
  },
  {
    key: "events_calendaring",
    label: "Events & Google Calendar Sync",
    status: "built_reused",
    specPath: "docs/design-events.md",
    ivIntegrationHook:
      "IV meetings are IS Web events owned by the IV program; iv_events adds the agenda links, minutes and recording, and decisions and documents link to the event.",
    fallbackRoute: "/iv/meetings",
    summary:
      "Recurring RRULE series, RSVPs, and Google Calendar invites belong to IS Web Events & Calendaring (docs/design-calendaring.md).",
  },
  {
    key: "video_recordings",
    label: "Video Recordings (Bunny Stream)",
    status: "deferred_adapter",
    specPath: "docs/design-video.md",
    ivIntegrationHook:
      "iv_events.recordingUrl and iv_documents.storagePath will accept IS Web video IDs / playback URLs once shipped.",
    fallbackRoute: "/iv/commons",
    summary:
      "Large video upload/transcoding/signed playback will live in IS Web's Bunny Stream pipeline rather than inside IV.",
  },
  {
    key: "messaging",
    label: "Member Messaging",
    status: "deferred_adapter",
    specPath: null,
    ivIntegrationHook: "IV entity member rosters link directly to IS Web member profiles (/members/[id]).",
    fallbackRoute: "/members",
    summary:
      "Direct and group messaging are shared IS Web capabilities; IV uses profile links and entity comments in Phase 1.",
  },
];

export type WishesAdapter = {
  listForProgram: (programId: string) => Promise<{
    status: "stub";
    specPath: string;
    items: Array<{ id: string; title: string; authorName: string | null }>;
  }>;
};

export const wishesAdapter: WishesAdapter = {
  async listForProgram() {
    return {
      status: "stub",
      specPath: "docs/spec-wishes.md",
      items: [],
    };
  },
};
