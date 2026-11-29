// Wires the Buttondown sync to production: the env-keyed client, the lock,
// logging and Sentry. The cron and the admin buttons run the broad sweep; the
// inline hooks run one profile.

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
  // The run id on the lock and in every log event: "cron:<iso>",
  // "admin:<profileId>:<dry-run|write>" or "resync:<reason>:<profileId>".
  acquiredBy: string;
  write: boolean;
  // Omit for the broad sweep.
  scopeProfileIds?: string[];
  // Retries while another run holds the lock. Default 0.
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

const httpClient = (apiKey: string, write: boolean, fields: Record<string, string>) =>
  createButtondownClient({ apiKey, write, logger: (event) => log.info("buttondown http", { ...event, ...fields }) });

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const runButtondownSyncForServer = async (options: RunButtondownSyncOptions): Promise<RunResult> => {
  const runId = options.acquiredBy;

  // Lock #2 from "Prod-only by construction": without the key, a soft skip.
  const apiKey = process.env.BUTTONDOWN_API_KEY;
  if (!apiKey) {
    log.warn("buttondown sync", { action: "skipped-api-key-missing", acquiredBy: runId });
    return { status: "skipped", reason: "api_key_missing" };
  }

  // Attempts and wait time are logged, to show how often a retry helps.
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
    // A lock held through every retry means a run is overdue, so it pages. The
    // message stays constant (runId rides in tags), so an ongoing overlap is
    // one Sentry issue, not one per cron.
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
        // Axiom queries key on this message and fields.action (docs/doc-axiom.md).
        log.info("buttondown sync", event);
        // The run continues past a profile's error, so report each one here.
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

// Called from PUT /me on the first save. Swallows failures so the save
// succeeds; the cron catches up.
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

// Tagged on Sentry events and Axiom fields.
export type ProfileResyncReason = "join-program" | "leave-program" | "admin-remove-participant" | "update-name";

// Syncs one profile within the request, so a tag or name change needn't wait
// for the cron. Swallows errors so the member's action succeeds.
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
      // Wait out brief contention with another run rather than page.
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
