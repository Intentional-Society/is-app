import { useCallback, useEffect, useState } from "react";

import { BUILD } from "@/lib/build-identity";
import { checkLiveVersion, useLiveVersion } from "@/lib/live-version";
import {
  computeUpdateTier,
  FEATURE_INITIAL_HOLD_MS,
  isUpdateDue,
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
  const live = useLiveVersion();
  const [patchDismissedAt, setPatchDismissedAt] = useState<number | null>(null);
  const [featureDismissedAt, setFeatureDismissedAt] = useState<number | null>(null);

  // In an effect, so render never reads localStorage.
  useEffect(() => {
    setPatchDismissedAt(readDismissal(DISMISSED_KEY.patch));
    setFeatureDismissedAt(readDismissal(DISMISSED_KEY.feature));
  }, []);

  useEffect(() => {
    void checkLiveVersion(); // on mount

    // On focus, when a member returns to possibly stale code; no timer runs in
    // the background.
    const onFocus = () => void checkLiveVersion();
    const onVisible = () => {
      if (document.visibilityState === "visible") void checkLiveVersion();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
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
