// Wires the Buttondown sync core to production concerns: the env-keyed real
// client, the concurrency lock, structured logging, and Sentry alerting.
//
// Entry points: the cron endpoint and the admin "Sync now" buttons run the
// broad sweep (runButtondownSyncForServer); the inline hooks on first
// profile save and on membership or name changes run one profile.

import { captureException as Sentry_captureException, captureMessage as Sentry_captureMessage } from "@sentry/nextjs";
import { log } from "next-axiom";

import { createButtondownClient } from "./buttondown";
import {
  runButtondownSync,
  runFirstProfileSaveSync,
  type SyncRunSummary,
  type UnsubscribeAlert,
} from "./buttondown-sync";
import { acquireLock, releaseLock } from "./sync-locks";

// The sync_locks row every Buttondown sync run holds while it works.
export const BUTTONDOWN_LOCK_NAME = "buttondown";

// Lock #4 from the design doc's "Prod-only by construction": the cron and the
// inline hooks write only where BUTTONDOWN_SYNC_WRITE=1; anywhere else they
// dry-run. The admin buttons choose write or dry-run explicitly.
export const syncWriteEnabled = (): boolean => process.env.BUTTONDOWN_SYNC_WRITE === "1";

export type RunButtondownSyncOptions = {
  // Identifier for this run, recorded on the lock and in every log
  // event. Cron uses "cron:<iso-timestamp>"; admin uses
  // "admin:<profileId>:<dry-run|write>"; per-profile resync uses
  // "resync:<reason>:<profileId>".
  acquiredBy: string;
  // Whether this run is allowed to write. The client itself enforces
  // the gate; the runner threads it through and uses it in logs.
  write: boolean;
  // Narrow the reconciler to a specific set of profiles, so an inline hook
  // doesn't walk the whole audience. Omit for the daily broad sweep.
  scopeProfileIds?: string[];
  // If the lock is held by another run, sleep lockRetryDelayMs and retry, up
  // to lockRetries times. Default 0: a held lock surfaces immediately.
  lockRetries?: number;
  lockRetryDelayMs?: number;
};

export type RunResult =
  | { status: "ok"; summary: SyncRunSummary }
  | { status: "skipped"; reason: "api_key_missing" | "lock_held" };

// The fingerprint gives each member their own issue; Sentry's default
// grouping (message + stack) would merge every member into one.
export const captureUnsubscribeAlert = (alert: UnsubscribeAlert, tags: Record<string, string>): void => {
  Sentry_captureException(new Error("buttondown.unsubscribed_member"), {
    fingerprint: ["buttondown.unsubscribed_member", alert.profileId],
    extra: { ...alert },
    tags: { feature: "buttondown-sync", ...tags },
  });
};

// The real client, logging one "buttondown http" event per call.
const httpClient = (apiKey: string, write: boolean, fields: Record<string, string>) =>
  createButtondownClient({ apiKey, write, logger: (event) => log.info("buttondown http", { ...event, ...fields }) });

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const runButtondownSyncForServer = async (options: RunButtondownSyncOptions): Promise<RunResult> => {
  const runId = options.acquiredBy;

  // Lock #2 from the design doc's "Prod-only by construction" — the sync is a
  // no-op in any environment without the API key, a soft skip rather than an
  // error.
  const apiKey = process.env.BUTTONDOWN_API_KEY;
  if (!apiKey) {
    log.warn("buttondown sync", { action: "skipped-api-key-missing", acquiredBy: runId });
    return { status: "skipped", reason: "api_key_missing" };
  }

  // Attempts and total wait ride on the final ack (lock-acquired) or fail
  // (skipped-lock-held), so Axiom can answer "how often does retry save us?"
  const lockRetries = options.lockRetries ?? 0;
  const lockRetryDelayMs = options.lockRetryDelayMs ?? 0;
  let attempts = 1;
  let got = await acquireLock(BUTTONDOWN_LOCK_NAME, runId);
  while (!got && attempts <= lockRetries) {
    await new Promise((resolve) => setTimeout(resolve, lockRetryDelayMs));
    attempts++;
    got = await acquireLock(BUTTONDOWN_LOCK_NAME, runId);
  }
  const lockFields = { acquiredBy: runId, attempts, waitedMs: (attempts - 1) * lockRetryDelayMs };
  if (!got) {
    log.warn("buttondown sync", { action: "skipped-lock-held", ...lockFields });
    // A lock held through every retry means the previous run is still going
    // well past its expected window — a real signal, so it pages. The
    // fingerprint stays stable: one issue per ongoing overlap, not one per
    // cron.
    Sentry_captureMessage("buttondown.sync_lock_held", {
      level: "warning",
      tags: { feature: "buttondown-sync", action: "skipped-lock-held", acquiredBy: runId },
      extra: { attempts, waitedMs: lockFields.waitedMs },
    });
    return { status: "skipped", reason: "lock_held" };
  }
  log.info("buttondown sync", { action: "lock-acquired", ...lockFields });

  try {
    const summary = await runButtondownSync({
      client: httpClient(apiKey, options.write, { runId }),
      runId,
      write: options.write,
      scopeProfileIds: options.scopeProfileIds,
      log: (event) => {
        // Axiom queries filter on the "buttondown sync" message and split
        // on fields.action.
        log.info("buttondown sync", event);
        // The sync core keeps going past a per-profile error (so one bad
        // profile doesn't kill the run); re-raising it to Sentry here keeps
        // the alert story independent of parsing Axiom logs.
        if (event.action === "error") {
          Sentry_captureException(new Error("buttondown.sync_profile_error"), {
            tags: { feature: "buttondown-sync", action: "sync-error", runId, errorKind: event.errorKind },
            extra: { profileId: event.profileId, message: event.message },
          });
        }
      },
      raiseUnsubscribeAlert: (alert) => captureUnsubscribeAlert(alert, { runId, acquiredBy: runId }),
    });
    return { status: "ok", summary };
  } finally {
    await releaseLock(BUTTONDOWN_LOCK_NAME, runId);
  }
};

// Best-effort inline hook called from PUT /me on the first save. Swallows all
// failures: profile-save UX is the priority and the cron is the safety net
// for whatever this misses. Soft-skips when BUTTONDOWN_API_KEY isn't set
// (dev / preview).
export const runFirstProfileSaveForServer = async (params: { profileId: string; email: string }): Promise<void> => {
  const apiKey = process.env.BUTTONDOWN_API_KEY;
  if (!apiKey) return;
  const { profileId } = params;
  const runId = `first-save:${profileId}`;
  const write = syncWriteEnabled();
  try {
    await runFirstProfileSaveSync({
      ...params,
      client: httpClient(apiKey, write, { runId, path_kind: "first-profile-save" }),
      raiseUnsubscribeAlert: (alert) => captureUnsubscribeAlert(alert, { path: "first-profile-save", runId }),
    });
    log.info("buttondown sync", { action: "first-profile-save-applied", profileId, runId, write });
  } catch (err) {
    log.warn("buttondown sync", { action: "first-profile-save-failed", profileId, runId, message: errorMessage(err) });
    Sentry_captureException(err, {
      tags: { feature: "buttondown-sync", path: "first-profile-save", runId },
      extra: { profileId },
    });
  }
};

// Why an inline per-profile resync fired. Each shows up as a Sentry tag and
// an Axiom field, so "how often does a program-join resync end in an error?"
// needs no log-string parsing.
export type ProfileResyncReason = "join-program" | "leave-program" | "admin-remove-participant" | "update-name";

// Best-effort inline resync for a single profile, so a tag or name change
// shows up in Buttondown within the request instead of after the next cron.
// Delegates to the broad runner with a single-profile scope, inheriting its
// lock, alerting, telemetry and write gate. Swallows errors so the member's
// action isn't blocked; the cron catches up on anything missed.
export const runProfileResyncForServer = async (params: {
  profileId: string;
  reason: ProfileResyncReason;
}): Promise<void> => {
  if (!process.env.BUTTONDOWN_API_KEY) return;
  const { profileId, reason } = params;
  try {
    const result = await runButtondownSyncForServer({
      acquiredBy: `resync:${reason}:${profileId}`,
      write: syncWriteEnabled(),
      scopeProfileIds: [profileId],
      // Inline resync is member-triggered, so brief contention with the
      // cron or another inline action should be hidden, not paged. Two
      // retries at 500ms cover the typical sub-second run and the long tail
      // (~P90).
      lockRetries: 2,
      lockRetryDelayMs: 500,
    });
    log.info("buttondown sync", {
      action: "profile-resync-applied",
      profileId,
      reason,
      status: result.status,
      ...(result.status === "skipped" ? { skipReason: result.reason } : {}),
    });
  } catch (err) {
    log.warn("buttondown sync", { action: "profile-resync-failed", profileId, reason, message: errorMessage(err) });
    Sentry_captureException(err, {
      tags: { feature: "buttondown-sync", path: "profile-resync", reason },
      extra: { profileId },
    });
  }
};
