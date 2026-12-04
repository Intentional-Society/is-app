import { useCallback, useEffect, useRef, useState } from "react";

import { apiClient } from "@/lib/api";
import { BUILD } from "@/lib/build-identity";
import {
  computeUpdateTier,
  FEATURE_INITIAL_HOLD_MS,
  isUpdateDue,
  type LiveVersion,
  PATCH_INITIAL_HOLD_MS,
  type UpdateTier,
} from "@/lib/update-tier";

// Each tier's last dismissal time. Urgent can't be dismissed.
const DISMISSED_KEY = {
  patch: "is-app:update-patch-dismissed-at",
  feature: "is-app:update-feature-dismissed-at",
} as const;

const readDismissal = (key: string): number | null => {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(key);
  const parsed = raw ? Number(raw) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
};

const writeDismissal = (key: string, ts: number): void => {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(key, String(ts));
  }
};

export type NewVersionState = {
  tier: UpdateTier | null;
  // Quiets a patch or feature banner for REPEAT_HOLD_MS.
  dismiss: () => void;
};

export function useNewVersionAvailable(): NewVersionState {
  const [live, setLive] = useState<LiveVersion | null>(null);
  const [patchDismissedAt, setPatchDismissedAt] = useState<number | null>(null);
  const [featureDismissedAt, setFeatureDismissedAt] = useState<number | null>(null);
  const inFlight = useRef(false);

  // In an effect, so render never reads localStorage.
  useEffect(() => {
    setPatchDismissedAt(readDismissal(DISMISSED_KEY.patch));
    setFeatureDismissedAt(readDismissal(DISMISSED_KEY.feature));
  }, []);

  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      // Focus and visibilitychange can fire together.
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        const res = await apiClient.api.version.$get();
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setLive(data);
      } catch {
        // Keep the last state; the next focus retries.
      } finally {
        inFlight.current = false;
      }
    };

    void check(); // on mount

    // On focus, when a member returns to possibly stale code; no timer runs in
    // the background.
    const onFocus = () => void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      // `inFlight` is shared across runs; a torn-down run holding it would block
      // the remount's poll (common under React's dev double-invoke).
      inFlight.current = false;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const rawTier = live ? computeUpdateTier(BUILD, live) : null;
  const now = Date.now();

  // The tier only climbs, so an escalation shows past a lower tier's dismissal.
  let tier: UpdateTier | null = null;
  if (rawTier === "urgent") {
    tier = "urgent";
  } else if (rawTier === "feature" && isUpdateDue(BUILD.builtAt, now, FEATURE_INITIAL_HOLD_MS, featureDismissedAt)) {
    tier = "feature";
  } else if (rawTier === "patch" && isUpdateDue(BUILD.builtAt, now, PATCH_INITIAL_HOLD_MS, patchDismissedAt)) {
    tier = "patch";
  }

  const dismiss = useCallback(() => {
    const ts = Date.now();
    if (rawTier === "patch") {
      writeDismissal(DISMISSED_KEY.patch, ts);
      setPatchDismissedAt(ts);
    } else if (rawTier === "feature") {
      writeDismissal(DISMISSED_KEY.feature, ts);
      setFeatureDismissedAt(ts);
    }
  }, [rawTier]);

  return { tier, dismiss };
}
