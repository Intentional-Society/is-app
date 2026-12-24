import { afterEach, expect, it, vi } from "vitest";

import { hasPendingWrites, trackedFetch } from "@/lib/pending-writes";

afterEach(() => vi.unstubAllGlobals());

it("counts a write until it is answered, and never a read", async () => {
  let answer = (_: Response) => {};
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => (answer = resolve)));
  const write = trackedFetch("/api/me", { method: "PUT" });
  expect(hasPendingWrites()).toBe(true);
  answer(new Response());
  await write;
  expect(hasPendingWrites()).toBe(false);

  const read = trackedFetch("/api/me");
  expect(hasPendingWrites()).toBe(false);
  answer(new Response());
  await read;
});

it.each(["GET", "POST"])(
  "explains a dropped connection on a %s, in place of the browser's own words",
  async (method) => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    await expect(trackedFetch("/api/me", { method })).rejects.toThrow(
      "Couldn't reach the server. Check your connection and try again.",
    );
    expect(hasPendingWrites()).toBe(false);
  },
);

it("passes on a request its caller cancelled", async () => {
  const cancelled = new DOMException("Aborted", "AbortError");
  vi.stubGlobal("fetch", () => Promise.reject(cancelled));
  await expect(trackedFetch("/api/me")).rejects.toBe(cancelled);
});
