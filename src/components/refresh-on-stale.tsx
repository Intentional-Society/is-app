"use client";

import { useEffect } from "react";

import { checkLiveVersion, isStale } from "@/lib/live-version";

// One auto-reload, then quiet for this long — a backstop against a reload
// loop if /api/version ever flaps. The normal path needs no cooldown: a
// reload makes the tab current, so the next check finds nothing stale.
const RELOAD_COOLDOWN_MS = 60_000;
const RELOAD_AT_KEY = "is-app:home-refreshed-at";

// On the home page, with no work to lose, a stale tab reloads at once, skipping
// the tier holds (docs/strategy-deployment.md).
export function RefreshOnStale() {
  useEffect(() => {
    // The reload is safe only before the member interacts. The check is an
    // async fetch, so a keystroke can land in that window; if it does, bail
    // and leave the update to the banner.
    let interacted = false;
    const markInteracted = () => {
      interacted = true;
    };
    window.addEventListener("keydown", markInteracted, { once: true });

    const check = async () => {
      if (interacted) return;
      const lastReload = Number(window.sessionStorage.getItem(RELOAD_AT_KEY) ?? 0);
      if (Date.now() - lastReload < RELOAD_COOLDOWN_MS) return;

      // A failed check is a non-event; the banner is the fallback.
      if (!(await checkLiveVersion())) return;
      if (interacted) return; // a keystroke may have landed during the fetch
      if (isStale()) {
        window.sessionStorage.setItem(RELOAD_AT_KEY, String(Date.now()));
        window.location.reload();
      }
    };

    void check();
    return () => window.removeEventListener("keydown", markInteracted);
  }, []);

  return null;
}
