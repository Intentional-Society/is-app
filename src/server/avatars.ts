import { randomUUID } from "node:crypto";
import { getCache } from "@vercel/functions";
import { eq } from "drizzle-orm";
import { log } from "next-axiom";
import sharp from "sharp";

import { supabaseAdmin } from "@/lib/supabase/admin";

import { db } from "./db";
import { profiles } from "./schema";

// Private: objects are reachable only by signed URL
// (docs/design-profile-pictures.md, decision 1).
export const AVATAR_BUCKET = "avatars";

// Re-signing rotates the URL's `?token=`, part of next/image's cache key, so
// each rotation re-fetches the source from Storage (the egress behind #382).
// Five days keeps rotation rare while a leaked URL still dies within the week;
// pair it with a high `images.minimumCacheTTL`. The cache window ends an hour
// early, so a URL never expires mid-use.
const SIGN_TTL_SECONDS = 5 * 24 * 60 * 60;
const CACHE_TTL_SECONDS = SIGN_TTL_SECONDS - 60 * 60;

// Vercel Runtime Cache, shared across a region's instances and surviving
// deploys. A per-instance cache loses its entries on every recycle and deploy,
// and each re-sign mints a new token, making browsers and the image optimizer
// re-download avatars they already had (#382). getCache() binds lazily, so
// module scope is safe; under `next dev` and vitest it is in-memory.
const cache = getCache({ namespace: "avatar-url" });

// Best-effort: a cache outage costs a re-sign, never a failed page.
const cacheGet = async (path: string): Promise<string | null> => {
  try {
    return ((await cache.get(path)) as string | null) ?? null;
  } catch {
    return null;
  }
};

const cacheSet = async (path: string, url: string): Promise<void> => {
  try {
    await cache.set(path, url, { ttl: CACHE_TTL_SECONDS, tags: ["avatar-url"] });
  } catch {
    // A lost write just means a future re-sign.
  }
};

// Path → signed URL. Misses are signed in one round-trip; empty inputs and
// paths that fail to sign are absent from the result.
export const resolveAvatarUrls = async (
  paths: readonly (string | null | undefined)[],
): Promise<Map<string, string>> => {
  const result = new Map<string, string>();
  const uniquePaths = [...new Set(paths.filter((p): p is string => !!p))];
  if (uniquePaths.length === 0) return result;

  const getStart = performance.now();
  const cached = await Promise.all(uniquePaths.map((path) => cacheGet(path)));
  const cacheGetMs = Math.round(performance.now() - getStart);

  const misses: string[] = [];
  uniquePaths.forEach((path, i) => {
    const url = cached[i];
    if (url) result.set(path, url);
    else misses.push(path);
  });

  let signMs = 0;
  let signFailed = false;
  if (misses.length > 0) {
    const signStart = performance.now();
    const { data, error } = await supabaseAdmin.storage.from(AVATAR_BUCKET).createSignedUrls(misses, SIGN_TTL_SECONDS);
    signMs = Math.round(performance.now() - signStart);
    if (error) {
      // A transient Storage error (often a 429 under a burst of renders) must
      // not 500 a page over an avatar; the misses fall back to initials.
      signFailed = true;
      log.error("avatar sign failed", {
        count: misses.length,
        message: error.message,
        statusCode: (error as { statusCode?: string }).statusCode,
      });
    } else {
      const sets: Promise<void>[] = [];
      for (const row of data ?? []) {
        if (row.error || !row.path || !row.signedUrl) continue;
        result.set(row.path, row.signedUrl);
        sets.push(cacheSet(row.path, row.signedUrl));
      }
      await Promise.all(sets);
    }
  }

  // A persistently low hit rate in prod means the shared cache isn't working.
  log.info("avatar url cache", {
    batch: uniquePaths.length,
    hits: uniquePaths.length - misses.length,
    misses: misses.length,
    cacheGetMs,
    signMs,
    signFailed,
  });

  return result;
};

// Swaps each row's stored `avatarPath` for a signed `avatarUrl`. The one place
// a path becomes a URL, so a raw path never reaches a client.
export const attachAvatarUrls = async <T extends { avatarPath: string | null }>(
  rows: readonly T[],
): Promise<(Omit<T, "avatarPath"> & { avatarUrl: string | null })[]> => {
  const signed = await resolveAvatarUrls(rows.map((r) => r.avatarPath));
  return rows.map(({ avatarPath, ...rest }) => ({
    ...rest,
    avatarUrl: avatarPath ? (signed.get(avatarPath) ?? null) : null,
  }));
};

// The browser shrinks images well below this; the cap guards against a client
// that doesn't (design doc, decision 3).
export const MAX_AVATAR_UPLOAD_BYTES = 1_000_000;

const AVATAR_DIMENSION = 1024;

// Re-encodes an upload as a 1024² cover-cropped WebP, EXIF orientation applied
// and metadata stripped. Throws on bytes that aren't an image.
// limitInputPixels guards against decompression bombs.
export const encodeAvatar = async (input: Buffer): Promise<Buffer> => {
  const encoded = await sharp(input, { limitInputPixels: 100_000_000 })
    .rotate()
    .resize(AVATAR_DIMENSION, AVATAR_DIMENSION, { fit: "cover" })
    .webp({ quality: 88 })
    .toBuffer();

  // When the native binary won't load, sharp silently falls back to its
  // WebAssembly build, whose Buffer views a SharedArrayBuffer. undici
  // stringifies such a body, so every byte >= 0x80 becomes U+FFFD (#469).
  // Copying into a normal Buffer makes the upload correct either way. The
  // check, made before the copy, is the only sign of the fallback.
  if (encoded.buffer instanceof SharedArrayBuffer) {
    log.error("sharp is running on its WebAssembly fallback runtime", { bytes: encoded.byteLength });
  }

  return Buffer.from(encoded);
};

// Uploads the object, points the profile row at it, then removes the old one,
// so a failure midway can orphan a file but never leave the row pointing at a
// missing object. Returns the new signed URL. The profile row must exist.
export const replaceAvatar = async (userId: string, webp: Buffer): Promise<string> => {
  const path = `${userId}/${randomUUID()}.webp`;

  const { error: uploadError } = await supabaseAdmin.storage
    .from(AVATAR_BUCKET)
    .upload(path, webp, { contentType: "image/webp", upsert: false });
  if (uploadError) throw uploadError;

  const [existing] = await db.select({ avatarPath: profiles.avatarPath }).from(profiles).where(eq(profiles.id, userId));
  // Single autocommit statement — safe on the transaction pooler.
  await db.update(profiles).set({ avatarPath: path }).where(eq(profiles.id, userId));

  if (existing?.avatarPath && existing.avatarPath !== path) {
    await supabaseAdmin.storage.from(AVATAR_BUCKET).remove([existing.avatarPath]);
  }

  return (await resolveAvatarUrls([path])).get(path) ?? "";
};

// Clears a user's avatar: nulls the column, then removes the object.
export const clearAvatar = async (userId: string): Promise<void> => {
  const [existing] = await db.select({ avatarPath: profiles.avatarPath }).from(profiles).where(eq(profiles.id, userId));
  if (!existing?.avatarPath) return;

  await db.update(profiles).set({ avatarPath: null }).where(eq(profiles.id, userId));
  await supabaseAdmin.storage.from(AVATAR_BUCKET).remove([existing.avatarPath]);
};
