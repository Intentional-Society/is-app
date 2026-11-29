import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

import { supabaseAdmin } from "@/lib/supabase/admin";
import app from "@/server/api";
import {
  AVATAR_BUCKET,
  attachAvatarUrls,
  encodeAvatar,
  MAX_AVATAR_UPLOAD_BYTES,
  resolveAvatarUrls,
} from "@/server/avatars";
import { db } from "@/server/db";
import { profiles } from "@/server/schema";

import { authAs, cleanup, createUser } from "./helpers";

// A genuinely-decodable image, built by sharp so the endpoint's own
// sharp decode succeeds.
const makeImage = (): Promise<Buffer> =>
  sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 120, g: 80, b: 200 } } })
    .png()
    .toBuffer();

const postAvatar = (bytes: Uint8Array, type: string) => {
  const form = new FormData();
  // Re-wrap so the Blob part is plain-ArrayBuffer-backed (satisfies BlobPart).
  form.append("file", new Blob([new Uint8Array(bytes)], { type }), "upload");
  return app.request("/api/me/avatar", { method: "POST", body: form });
};

const objectsFor = async (userId: string): Promise<string[]> => {
  const { data } = await supabaseAdmin.storage.from(AVATAR_BUCKET).list(userId);
  return (data ?? []).map((o) => o.name);
};

describe("POST/DELETE /api/me/avatar", () => {
  let userId: string;

  beforeAll(async () => {
    // Idempotent — the bucket is normally provisioned from config.toml,
    // but creating it here keeps the suite robust on an already-running
    // local stack. The "already exists" error is expected and ignored.
    await supabaseAdmin.storage.createBucket(AVATAR_BUCKET, {
      public: false,
      fileSizeLimit: "1MB",
      allowedMimeTypes: ["image/webp"],
    });
  });

  const avatarPath = async () =>
    (await db.select({ avatarPath: profiles.avatarPath }).from(profiles).where(eq(profiles.id, userId)))[0].avatarPath;

  beforeEach(async () => {
    userId = await createUser({ displayName: "Avatar Tester" });
    authAs(userId);
  });

  afterEach(async () => {
    const names = await objectsFor(userId);
    if (names.length > 0) {
      await supabaseAdmin.storage.from(AVATAR_BUCKET).remove(names.map((n) => `${userId}/${n}`));
    }
    await cleanup();
  });

  it("stores an uploaded image and points the profile row at it", async () => {
    const res = await postAvatar(await makeImage(), "image/png");

    expect(res.status).toBe(200);
    const body = (await res.json()) as { avatarUrl: string };
    expect(body.avatarUrl).toMatch(/^https?:\/\//);

    expect(await avatarPath()).toMatch(new RegExp(`^${userId}/[0-9a-f-]+\\.webp$`));
    expect(await objectsFor(userId)).toHaveLength(1);
  });

  it("accepts a JPEG upload (the browser webp-fallback path) and stores it as webp", async () => {
    // When a browser can't encode WebP via canvas.toBlob, the client
    // falls back to JPEG (avatar-uploader.tsx). The server must accept
    // it and canonicalize to the same 1024² webp object as any other.
    const jpeg = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 10, g: 200, b: 90 } } })
      .jpeg()
      .toBuffer();
    expect((await postAvatar(jpeg, "image/jpeg")).status).toBe(200);
    expect(await avatarPath()).toMatch(new RegExp(`^${userId}/[0-9a-f-]+\\.webp$`));
  });

  it.each([
    ["a non-image content type", new TextEncoder().encode("not an image"), "text/plain"],
    // Passes the content-type check, but sharp can't decode it.
    ["bytes that do not decode as an image", new TextEncoder().encode("still not an image"), "image/png"],
    ["an oversize upload", new Uint8Array(MAX_AVATAR_UPLOAD_BYTES + 1), "image/webp"],
  ])("rejects %s", async (_label, bytes, type) => {
    expect((await postAvatar(bytes, type)).status).toBe(400);
  });

  it("rejects an unauthenticated request", async () => {
    authAs(null);
    expect((await postAvatar(await makeImage(), "image/png")).status).toBe(401);
  });

  it("replacing an avatar removes the previous object", async () => {
    await postAvatar(await makeImage(), "image/png");
    const first = await avatarPath();
    await postAvatar(await makeImage(), "image/png");

    expect(await avatarPath()).not.toBe(first);
    // Exactly one object remains — the previous one was cleaned up.
    expect(await objectsFor(userId)).toHaveLength(1);
  });

  it("DELETE clears the column and removes the object", async () => {
    await postAvatar(await makeImage(), "image/png");

    expect((await app.request("/api/me/avatar", { method: "DELETE" })).status).toBe(200);
    expect(await avatarPath()).toBeNull();
    expect(await objectsFor(userId)).toHaveLength(0);
  });
});

describe("resolveAvatarUrls — a Storage failure degrades to initials", () => {
  it("returns a partial map instead of throwing when a batch sign fails", async () => {
    // The bug this guards against: a batch-level Storage error — typically a
    // 429 "too many connections" when a burst of renders all sign at once —
    // used to throw, 500ing the whole page over a decorative avatar. Signing
    // is best-effort, so a failure must leave the path unsigned (→ initials).
    const error = {
      name: "StorageApiError",
      message: "Too many connections issued to the database",
      statusCode: "429",
    };
    const fromSpy = vi.spyOn(supabaseAdmin.storage, "from").mockReturnValue({
      createSignedUrls: vi.fn().mockResolvedValue({ data: null, error }),
      // biome-ignore lint/suspicious/noExplicitAny: minimal Storage bucket stub
    } as any);

    try {
      // A unique path is always a cache miss, so the (mocked, failing) sign runs.
      const path = `${randomUUID()}/${randomUUID()}.webp`;

      const signed = await resolveAvatarUrls([path]);
      expect(signed.has(path)).toBe(false);

      // attachAvatarUrls surfaces the miss as a null avatarUrl, not an exception.
      const [row] = await attachAvatarUrls([{ avatarPath: path }]);
      expect(row.avatarUrl).toBeNull();
    } finally {
      fromSpy.mockRestore();
    }
  });
});

describe("encodeAvatar — the wasm-fallback corruption guard (#469)", () => {
  it("produces the canonical 1024² webp artifact", async () => {
    const meta = await sharp(await encodeAvatar(await makeImage())).metadata();

    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(1024);
    expect(meta.height).toBe(1024);
  });

  it("returns a Buffer safe to hand to fetch as a binary body", async () => {
    const encoded = await encodeAvatar(await makeImage());

    // The invariant that keeps replaceAvatar's Storage upload intact.
    // sharp's WebAssembly build returns a SharedArrayBuffer-backed view,
    // which undici stringifies rather than sending as bytes; encodeAvatar
    // copies so this holds whichever runtime loaded. It passes trivially on
    // a native runtime — the e2e avatar spec is what exercises the real
    // upload path — but it pins the contract the copy exists to provide.
    expect(encoded.buffer instanceof SharedArrayBuffer).toBe(false);
  });
});
