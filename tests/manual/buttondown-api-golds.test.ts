// Records Buttondown API golds against the live test newsletter.
//
// One gold per probe (raw HTTP and typed result) plus meta.json. Without
// BUTTONDOWN_TEST_API_KEY it no-ops.
//
// `response.body` is kept only for statuses other than 200 and 201; a success
// is already in `typed_result`, and fields we don't read would make noisy diffs.
//
// Invoked by:  npm run special:buttondown:record-api
//
// See docs/design-buttondown.md Appendix A.

import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { beforeAll, describe, expect, it } from "vitest";

import { ButtondownApiError, createButtondownClient } from "@/server/buttondown";

import { assertTestNewsletter, buildProbes, type ProbeContext, type ProbeResult } from "./_buttondown-probes";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const PROJECT_ROOT = resolve(HERE, "..", "..");
const GOLDS_DIR = resolve(PROJECT_ROOT, "tests", "functional", "server", "__data__", "buttondown", "golds");
const META_PATH = resolve(GOLDS_DIR, "meta.json");

type RecordedHttp = {
  request: { method: string; url: string; body: unknown };
  response: { status: number; body?: unknown };
};

// Tags each call with the active probe, so multi-call probes land in the right
// gold.
const createRecordingFetcher = () => {
  const calls = new Map<string, RecordedHttp[]>();
  let currentProbe = "";

  const setCurrentProbe = (name: string): void => {
    currentProbe = name;
  };

  const recordingFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? "GET";
    const reqBody = (() => {
      if (init?.body === undefined || init?.body === null) return undefined;
      if (typeof init.body !== "string") return "[non-string body]";
      try {
        return JSON.parse(init.body);
      } catch {
        return init.body;
      }
    })();

    const res = await fetch(input, init);
    const response: { status: number; body?: unknown } = { status: res.status };
    if (res.status !== 200 && res.status !== 201) {
      const text = await res.clone().text();
      response.body =
        text.length === 0
          ? null
          : (() => {
              try {
                return JSON.parse(text);
              } catch {
                return text;
              }
            })();
    }

    const entry: RecordedHttp = {
      request: { method, url, body: reqBody },
      response,
    };
    const list = calls.get(currentProbe) ?? [];
    list.push(entry);
    calls.set(currentProbe, list);
    return res;
  };

  return { fetch: recordingFetch, setCurrentProbe, calls };
};

const keyFingerprint = (key: string): string => `${key.slice(0, 3)}...${key.slice(-3)}`;

const detectRecordedBy = (): string => {
  try {
    return execSync("git config user.email", { encoding: "utf8" }).trim();
  } catch {
    return userInfo().username;
  }
};

// Load .env.prod at module evaluation so describe.skipIf below sees
// the key if present. A missing file is fine — the describe block
// then skips and the run no-ops.
loadEnv({ path: resolve(PROJECT_ROOT, ".env.prod"), quiet: true });

describe.skipIf(!process.env.BUTTONDOWN_TEST_API_KEY)("buttondown api golds (record)", () => {
  const apiKey = process.env.BUTTONDOWN_TEST_API_KEY ?? "";
  let results: ProbeResult[];
  let httpCalls: Map<string, RecordedHttp[]>;

  beforeAll(async () => {
    const recorder = createRecordingFetcher();
    // The probes use @fixture.test addresses; safety here is the key's scope
    // and assertTestNewsletter.
    const client = createButtondownClient({
      apiKey,
      write: true,
      fetcher: recorder.fetch,
      allowReservedTestEmails: true,
    });

    // The recorder writes too, so it checks the newsletter as the seed script
    // does.
    await assertTestNewsletter(client);

    const ctx: ProbeContext = { seededByEmail: new Map(), createdSubscriber: null };
    const out: ProbeResult[] = [];
    for (const probe of buildProbes()) {
      recorder.setCurrentProbe(probe.name);
      try {
        const raw = await probe.run(client, ctx);
        out.push({ name: probe.name, result: raw === undefined ? { __void: true } : raw });
      } catch (err) {
        if (err instanceof ButtondownApiError) {
          out.push({
            name: probe.name,
            result: { __error: { name: err.name, status: err.status } },
          });
        } else {
          throw err;
        }
      }
    }
    results = out;
    httpCalls = recorder.calls;

    mkdirSync(GOLDS_DIR, { recursive: true });
  }, 60_000);

  it("writes one gold file per probe", () => {
    for (const probeResult of results) {
      const gold = {
        probe: probeResult.name,
        http_calls: httpCalls.get(probeResult.name) ?? [],
        typed_result: probeResult.result,
      };
      const probePath = resolve(GOLDS_DIR, `${probeResult.name}.json`);
      writeFileSync(probePath, `${JSON.stringify(gold, null, 2)}\n`);
    }
    expect(results.map((r) => r.name)).toEqual(buildProbes().map((p) => p.name));
  });

  it("writes meta.json", () => {
    const meta = {
      api_version: process.env.BUTTONDOWN_TEST_API_VERSION ?? "unknown",
      key_fingerprint: keyFingerprint(apiKey),
      recorded_at: new Date().toISOString(),
      recorded_by: detectRecordedBy(),
    };
    writeFileSync(META_PATH, `${JSON.stringify(meta, null, 2)}\n`);
    const readBack = JSON.parse(readFileSync(META_PATH, "utf8")) as { key_fingerprint: string };
    expect(readBack.key_fingerprint).toBe(meta.key_fingerprint);
  });
});
