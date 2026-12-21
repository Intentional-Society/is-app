function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Validate a post-auth redirect target so open-redirect payloads (absolute URLs,
 * protocol-relative `//host`, backslash `/\host`, control chars) fall back to
 * `fallback`.
 */
export function safeRedirectPath(next: string | null | undefined, fallback = "/"): string {
  if (!next?.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || hasControlChars(next)) {
    return fallback;
  }
  try {
    const parsed = new URL(next, "http://localhost");
    if (parsed.origin !== "http://localhost") return fallback;
    // Parsing drops dot segments, so `/.//host` comes out as `//host`.
    if (parsed.pathname.startsWith("//")) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
