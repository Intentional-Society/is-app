export const ivPublicKey = () => ["iv", "public"] as const;
export const ivPortalKey = () => ["iv", "portal"] as const;
export const ivEntitiesKey = (type?: string, stage?: string, affiliation?: string) =>
  ["iv", "entities", type ?? "all", stage ?? "all", affiliation ?? "all"] as const;
export const ivEntityDetailKey = (slug: string) => ["iv", "entity", slug] as const;
export const ivMeetingsKey = () => ["iv", "meetings"] as const;
export const ivCommonsKey = (query?: string) => ["iv", "commons", query ?? ""] as const;
export const ivTreasuryKey = () => ["iv", "treasury"] as const;
