// The update banner's tier logic, kept pure; use-new-version-available.ts adds
// polling and dismissal. See docs/strategy-deployment.md.

export type UpdateTier = "patch" | "feature" | "urgent";

// What GET /api/version reports about current production.
export type LiveVersion = {
  id: string;
  appVersion: string;
  urgentReleasedAt: string;
};

// The open tab's frozen identity, baked in at build time.
export type BuildIdentity = {
  id: string;
  appVersion: string;
  builtAt: string;
};

// How old the running build must be before each tier's banner first appears:
// a feature sooner than a patch, but neither interrupts a fresh session.
export const PATCH_INITIAL_HOLD_MS = 6 * 60 * 60 * 1000;
export const FEATURE_INITIAL_HOLD_MS = 2 * 60 * 60 * 1000;

// Quiet time after a dismissal, well inside Skew Protection's 7-day Max Age so
// a tab is re-nudged before its pin lapses.
export const REPEAT_HOLD_MS = 8 * 60 * 60 * 1000;

// The highest tier among newer deploys (urgent > feature > patch), or null on
// current production.
export function computeUpdateTier(build: BuildIdentity, live: LiveVersion): UpdateTier | null {
  if (live.id === build.id) return null;
  // The tab predates a fix that older clients must not keep running.
  if (Date.parse(build.builtAt) < Date.parse(live.urgentReleasedAt)) return "urgent";
  if (live.appVersion > build.appVersion) return "feature";
  return "patch";
}

// Whether a patch or feature banner should show: once the build is
// `initialHoldMs` old, and not within REPEAT_HOLD_MS of its tier's last
// dismissal. Separate dismissals let a feature pierce a dismissed patch.
// Urgent skips this.
export function isUpdateDue(
  builtAt: string,
  now: number,
  initialHoldMs: number,
  lastDismissalAt: number | null,
): boolean {
  if (now - Date.parse(builtAt) < initialHoldMs) return false;
  if (lastDismissalAt !== null && now - lastDismissalAt < REPEAT_HOLD_MS) return false;
  return true;
}
