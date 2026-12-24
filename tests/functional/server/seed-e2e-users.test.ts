import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";

const E2E_ID = "e2e00000-0000-4000-8000-000000000000";

// Runs scripts/seed-e2e-users.mjs against a stand-in for Supabase's auth API,
// which refuses the first write, so the script stops before the database.
it("finds its account when other local accounts fill the first page", async () => {
  const users = Array.from({ length: 60 }, (_, n) => ({ id: `u${n}`, email: `member${n}@example.com` }));
  users.push({ id: E2E_ID, email: "e2e-regular@testfake.local" });

  const writes: string[] = [];
  const auth = createServer((req, res) => {
    const { pathname, searchParams } = new URL(req.url ?? "", "http://auth");
    res.setHeader("content-type", "application/json");
    if (req.method === "GET") {
      const size = Number(searchParams.get("per_page")) || 50;
      res.end(JSON.stringify({ users: users.slice(0, size), aud: "" }));
      return;
    }
    writes.push(`${req.method} ${pathname}`);
    res.statusCode = 400;
    res.end(JSON.stringify({ message: "refused" }));
  });
  await new Promise<void>((resolve) => auth.listen(0, "127.0.0.1", resolve));

  const env = {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${(auth.address() as AddressInfo).port}`,
    SUPABASE_SECRET_KEY: "stand-in",
    E2E_REGULAR_PASSWORD: "stand-in",
    E2E_ADMIN_PASSWORD: "stand-in",
  };
  const script = spawn(process.execPath, ["scripts/seed-e2e-users.mjs"], { env, stdio: "ignore" });
  await new Promise((resolve) => script.on("exit", resolve));
  auth.close();
  expect(writes).toEqual([`PUT /auth/v1/admin/users/${E2E_ID}`]);
});
