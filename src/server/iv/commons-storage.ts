import { supabaseAdmin } from "@/lib/supabase/admin";

export const IV_COMMONS_BUCKET = "iv-commons";
export const MAX_COMMONS_UPLOAD_BYTES = 20 * 1024 * 1024;
const SIGN_TTL_SECONDS = 3600;

function sanitizeFileName(fileName: string): string {
  const baseName = fileName.split(/[\\/]/).pop() ?? "";
  const cleaned = baseName
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (!cleaned || cleaned === "." || cleaned === "..") {
    return "artifact";
  }

  if (cleaned.length <= 120) return cleaned;

  const dotIdx = cleaned.lastIndexOf(".");
  if (dotIdx > 0 && cleaned.length - dotIdx <= 16) {
    const ext = cleaned.slice(dotIdx);
    const stem = cleaned.slice(0, 120 - ext.length).replace(/-+$/g, "");
    return `${stem || "artifact"}${ext}`;
  }
  return cleaned.slice(0, 120);
}

export function extractCommonsFileName(storagePath: string | null): string | null {
  if (!storagePath) return null;
  const parts = storagePath.split("/").filter(Boolean);
  return parts.at(-1) ?? null;
}

export async function ensureCommonsBucket(): Promise<void> {
  const { data } = await supabaseAdmin.storage.getBucket(IV_COMMONS_BUCKET);
  if (data) return;

  const { error } = await supabaseAdmin.storage.createBucket(IV_COMMONS_BUCKET, {
    public: false,
  });
  if (error && !/already exists/i.test(error.message)) {
    throw error;
  }
}

export async function uploadCommonsFile(
  programId: string,
  docId: string,
  fileName: string,
  data: Uint8Array,
  contentType: string,
): Promise<string> {
  await ensureCommonsBucket();
  const safeName = sanitizeFileName(fileName);
  const storagePath = `${programId}/${docId}/${safeName}`;

  const { error } = await supabaseAdmin.storage.from(IV_COMMONS_BUCKET).upload(storagePath, Buffer.from(data), {
    contentType: contentType || "application/octet-stream",
    upsert: true,
  });

  if (error) throw error;
  return storagePath;
}

export async function removeCommonsFile(storagePath: string): Promise<void> {
  await supabaseAdmin.storage.from(IV_COMMONS_BUCKET).remove([storagePath]);
}

export async function signCommonsDownloadUrl(storagePath: string | null): Promise<string | null> {
  if (!storagePath) return null;
  try {
    const { data, error } = await supabaseAdmin.storage
      .from(IV_COMMONS_BUCKET)
      .createSignedUrl(storagePath, SIGN_TTL_SECONDS);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  } catch {
    return null;
  }
}
