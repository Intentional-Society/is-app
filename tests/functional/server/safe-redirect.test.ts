import { describe, expect, it } from "vitest";

import { safeRedirectPath } from "@/lib/safe-redirect";

describe("safeRedirectPath", () => {
  it("accepts relative paths under /", () => {
    expect(safeRedirectPath("/iv")).toBe("/iv");
    expect(safeRedirectPath("/iv/funds/my-fund?tab=notes#top")).toBe("/iv/funds/my-fund?tab=notes#top");
    expect(safeRedirectPath("/")).toBe("/");
  });

  it("falls back when empty or missing", () => {
    expect(safeRedirectPath(undefined)).toBe("/");
    expect(safeRedirectPath(null)).toBe("/");
    expect(safeRedirectPath("")).toBe("/");
    expect(safeRedirectPath(undefined, "/iv")).toBe("/iv");
  });

  it("rejects open-redirect payloads", () => {
    expect(safeRedirectPath("https://evil.com")).toBe("/");
    expect(safeRedirectPath("http://evil.com/iv")).toBe("/");
    expect(safeRedirectPath("//evil.com/iv")).toBe("/");
    expect(safeRedirectPath("/\\evil.com")).toBe("/");
    expect(safeRedirectPath("javascript:alert(1)")).toBe("/");
    expect(safeRedirectPath("/iv\nLocation: https://evil.com")).toBe("/");
  });

  it("rejects paths that become protocol-relative once dot segments resolve", () => {
    for (const next of ["/.//evil.com", "/x/..//evil.com", "/%2e//evil.com", "/./\\evil.com", "/..//evil.com/iv"]) {
      expect(safeRedirectPath(next)).toBe("/");
    }
    expect(safeRedirectPath("/iv/../me")).toBe("/me");
  });
});
