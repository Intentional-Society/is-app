// Access keys shared by client and server (docs/design-access-control.md).
// An object's `visible_to` lists keys; a viewer sees it when the list shares
// a key with the viewer's own. An empty list means the creator only.

import type { EventVisibility } from "@/lib/events";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PUBLIC_KEY = "public";
export const WEB_KEY = "web";

export const ACCESS_KEY_KINDS = ["profile", "program", "entity", "event"] as const;
export type AccessKeyKind = (typeof ACCESS_KEY_KINDS)[number];

export const accessKey = (kind: AccessKeyKind, id: string): string => `${kind}:${id}`;

export const isAccessKey = (value: unknown): value is string => {
  if (value === PUBLIC_KEY || value === WEB_KEY) return true;
  if (typeof value !== "string") return false;
  const sep = value.indexOf(":");
  if (sep < 0) return false;
  return (ACCESS_KEY_KINDS as readonly string[]).includes(value.slice(0, sep)) && UUID.test(value.slice(sep + 1));
};

// The ids of one kind named in a key list.
export const idsOfKind = (keys: readonly string[], kind: AccessKeyKind): string[] =>
  keys.filter((k) => k.startsWith(`${kind}:`)).map((k) => k.slice(kind.length + 1));

// Authoring presets. Each writes a fixed key list; "custom" describes a
// stored list that matches no preset.
export const ACCESS_AUDIENCES = ["public", "web", "program", "entities", "only_me"] as const;
export type AccessAudience = (typeof ACCESS_AUDIENCES)[number];

export const ACCESS_AUDIENCE_LABELS: Record<AccessAudience | "custom", string> = {
  public: "Public",
  web: "All IS Web members",
  program: "Program participants",
  entities: "Members of chosen spaces",
  only_me: "Only me",
  custom: "Custom",
};

export const isAccessAudience = (value: unknown): value is AccessAudience =>
  typeof value === "string" && (ACCESS_AUDIENCES as readonly string[]).includes(value);

export type Access = {
  audience: AccessAudience | "custom";
  // The spaces named, for the "entities" audience.
  entityIds: string[];
};

export type AccessInput = { audience: AccessAudience; entityIds?: string[] };

// The shape of an `access` request field; null when malformed.
export function parseAccessInput(value: unknown): AccessInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { audience, entityIds } = value as { audience?: unknown; entityIds?: unknown };
  if (!isAccessAudience(audience)) return null;
  if (entityIds === undefined) return { audience };
  if (!Array.isArray(entityIds) || !entityIds.every((id) => isAccessKey(`entity:${id}`))) return null;
  return { audience, entityIds: entityIds as string[] };
}

export function audienceToKeys(audience: AccessAudience, opts: { programId: string; entityIds: string[] }): string[] {
  switch (audience) {
    case "public":
      return [PUBLIC_KEY];
    case "web":
      return [WEB_KEY];
    case "program":
      return [accessKey("program", opts.programId)];
    case "entities":
      return [...new Set(opts.entityIds)].map((id) => accessKey("entity", id));
    case "only_me":
      return [];
  }
}

export function keysToAccess(keys: readonly string[], programId: string | null): Access {
  if (keys.length === 0) return { audience: "only_me", entityIds: [] };
  if (keys.length === 1 && keys[0] === PUBLIC_KEY) return { audience: "public", entityIds: [] };
  if (keys.length === 1 && keys[0] === WEB_KEY) return { audience: "web", entityIds: [] };
  if (keys.length === 1 && programId && keys[0] === accessKey("program", programId)) {
    return { audience: "program", entityIds: [] };
  }
  const entityIds = idsOfKind(keys, "entity");
  if (entityIds.length === keys.length) return { audience: "entities", entityIds };
  return { audience: "custom", entityIds };
}

// The keys an event's visibility tier stands for (docs/design-events.md).
export function eventVisibilityToKeys(
  visibility: EventVisibility,
  opts: { eventId: string; programId: string | null },
): string[] {
  switch (visibility) {
    case "public":
      return [PUBLIC_KEY];
    case "web":
      return [WEB_KEY];
    case "program":
      return opts.programId
        ? [accessKey("event", opts.eventId), accessKey("program", opts.programId)]
        : [accessKey("event", opts.eventId)];
    case "invitees":
      return [accessKey("event", opts.eventId)];
  }
}
