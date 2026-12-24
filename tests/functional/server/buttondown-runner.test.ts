import { captureException as Sentry_captureException } from "@sentry/nextjs";
import { describe, expect, it, vi } from "vitest";

import { captureUnsubscribeAlert, runFirstProfileSaveForServer } from "@/server/buttondown-runner";

import { cleanup, createUser } from "./helpers";

const mockCaptureException = vi.mocked(Sentry_captureException);

describe("captureUnsubscribeAlert", () => {
  it("fingerprints the Sentry event per member so each gets its own issue", () => {
    captureUnsubscribeAlert(
      {
        profileId: "profile-a",
        email: "a@example.com",
        programSlugsHeld: ["weekly-web-updates"],
        buttondownTagsOnSubscriber: ["Weekly Web Updates"],
      },
      { runId: "cron:x" },
    );
    captureUnsubscribeAlert(
      {
        profileId: "profile-b",
        email: "b@example.com",
        programSlugsHeld: ["weekly-web-updates"],
        buttondownTagsOnSubscriber: [],
      },
      { runId: "cron:x" },
    );

    const [first, second] = mockCaptureException.mock.calls;
    expect(first[1]).toMatchObject({ fingerprint: ["buttondown.unsubscribed_member", "profile-a"] });
    expect(second[1]).toMatchObject({ fingerprint: ["buttondown.unsubscribed_member", "profile-b"] });
  });
});

describe("runFirstProfileSaveForServer", () => {
  it("reports a Buttondown outage without failing the member's save", async () => {
    vi.stubEnv("BUTTONDOWN_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Buttondown is down")));
    mockCaptureException.mockClear();
    try {
      const profileId = await createUser({ displayName: "First Saver" });
      await expect(runFirstProfileSaveForServer({ profileId, email: "saver@example.com" })).resolves.toBeUndefined();
      expect(mockCaptureException).toHaveBeenCalledOnce();
      expect(mockCaptureException.mock.calls[0][1]).toMatchObject({ tags: { path: "first-profile-save" } });
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      await cleanup();
    }
  });
});
