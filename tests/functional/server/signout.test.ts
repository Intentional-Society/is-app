import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";

const signOut = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { signOut } }) }));

import { POST } from "@/app/signout/route";

// 303 makes the browser fetch /signin with GET. A 307 would repeat the POST, and
// refreshing the page would then ask to resubmit it.
it("signs out, then sends the browser to /signin with a GET", async () => {
  const res = await POST(new NextRequest("http://localhost/signout", { method: "POST" }));
  expect(signOut).toHaveBeenCalledOnce();
  expect(res.status).toBe(303);
  expect(res.headers.get("location")).toBe("http://localhost/signin");
});
