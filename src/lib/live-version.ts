import { useSyncExternalStore } from "react";

import { apiClient } from "@/lib/api";
import { BUILD } from "@/lib/build-identity";
import { computeUpdateTier, type LiveVersion } from "@/lib/update-tier";

// The latest GET /api/version result, shared by the update banner, the home
// safe-refresh and FreshLink (docs/strategy-deployment.md). Module state, so it
// survives in-app navigation and every reader sees the same answer.
let live: LiveVersion | null = null;
let inFlight: Promise<LiveVersion | null> | null = null;
const listeners = new Set<() => void>();

// A stalled request would otherwise be shared by every later check, so it is
// abandoned in time for the next focus to retry.
const CHECK_TIMEOUT_MS = 10_000;

async function fetchLiveVersion(): Promise<LiveVersion | null> {
  try {
    const res = await apiClient.api.version.$get(undefined, {
      init: { signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) },
    });
    if (!res.ok) return null;
    const data = await res.json();
    live = data;
    for (const listener of listeners) listener();
    return data;
  } catch {
    // Keep the last result; the next check retries.
    return null;
  }
}

// Polls /api/version and resolves to this check's result, or null if it
// failed. Callers that overlap (focus and visibilitychange fire together; the
// banner and the home safe-refresh both check on mount) share one request.
export function checkLiveVersion(): Promise<LiveVersion | null> {
  if (!inFlight) {
    inFlight = fetchLiveVersion().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function useLiveVersion(): LiveVersion | null {
  return useSyncExternalStore(
    subscribe,
    () => live,
    () => null,
  );
}

// Whether production has moved past this tab's build, ignoring the banner's
// tier holds. False until a check has succeeded.
export function isStale(): boolean {
  return live !== null && computeUpdateTier(BUILD, live) !== null;
}
