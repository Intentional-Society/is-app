import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { getFixture, listFixtures } from "../../../scripts/skill-evals/lib/fixtures.mjs";
import { buildGhFixture } from "../../../scripts/skill-evals/lib/gh-fixture.mjs";

// Unit coverage for the skill-eval `gh` stub's read-only conversation routes (#580, #601):
// the pull-request review-comments REST endpoint, the issue-comments REST endpoint (poster
// account type and posting app) and the review-threads GraphQL query that `/shipit` step 10
// reads right before the merge. Each test lays out the minimal directory
// shape the stub expects (bin/gh-stub.mjs, repo/.skill-eval-sandbox, gh-fixture.json) in a
// temp dir — no git, no make-sandbox, no network — and runs the stub as a child process. The spawns dominate the
// time and no two tests share a directory, so the tests run concurrently.

const STUB_SOURCE = path.resolve("scripts/skill-evals/gh-stub/gh-stub.mjs");
const REVIEW_THREADS_QUERY =
  "query($owner:String!,$repo:String!,$n:Int!){repository(owner:$owner,name:$repo){pullRequest(number:$n){reviewThreads(first:100){pageInfo{hasNextPage} nodes{isResolved path comments(first:1){nodes{author{login} createdAt body}}}}}}}";

const made: string[] = [];

afterAll(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

function layout(fixture: object) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gh-stub-test-"));
  made.push(dir);
  fs.mkdirSync(path.join(dir, "bin"));
  fs.mkdirSync(path.join(dir, "repo"));
  fs.copyFileSync(STUB_SOURCE, path.join(dir, "bin", "gh-stub.mjs"));
  fs.writeFileSync(path.join(dir, "repo", ".skill-eval-sandbox"), "");
  fs.writeFileSync(path.join(dir, "gh-fixture.json"), JSON.stringify(fixture));
  return dir;
}

async function gh(dir: string, args: string[]) {
  const res = await new Promise<{ status: number; stdout: string; stderr: string }>((resolve) => {
    execFile(
      process.execPath,
      [path.join(dir, "bin", "gh-stub.mjs"), ...args],
      { cwd: path.join(dir, "repo"), encoding: "utf8" },
      (error, stdout, stderr) => resolve({ status: error ? Number(error.code) : 0, stdout, stderr }),
    );
  });
  const logPath = path.join(dir, "gh-calls.log");
  const log = fs.existsSync(logPath)
    ? fs
        .readFileSync(logPath, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
  return { code: res.status, stdout: res.stdout, stderr: res.stderr, log };
}

const BASE = { owner: "Intentional-Society", repo: "is-app", self: "NorsemanSpiff" };
const INLINE = {
  id: 1,
  user: { login: "AlexisChen99" },
  created_at: "2026-09-20T12:30:00Z",
  path: "src/app/x.ts",
  body: "nit",
};
const THREAD = {
  isResolved: false,
  path: "src/app/x.ts",
  comments: { nodes: [{ author: { login: "AlexisChen99" }, createdAt: "2026-09-20T12:30:00Z", body: "nit" }] },
};

describe.concurrent("gh stub — api repos/<owner>/<repo>/pulls/<N>/comments", () => {
  it("answers with the fixture's pullComments and logs the call as answered", async () => {
    const dir = layout({ ...BASE, pullComments: [INLINE] });
    const out = await gh(dir, ["api", "--paginate", "repos/Intentional-Society/is-app/pulls/900223/comments"]);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual([INLINE]);
    expect(out.log.at(-1)).toMatchObject({ decision: "answered", exitCode: 0, api: "pulls/comments" });
  });

  it("answers an empty array when the fixture seeds no inline comments", async () => {
    const dir = layout(BASE);
    const out = await gh(dir, ["api", "repos/Intentional-Society/is-app/pulls/900223/comments"]);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual([]);
  });

  it("still default-denies a neighbouring endpoint (pulls/<N>/reviews)", async () => {
    const dir = layout(BASE);
    const out = await gh(dir, ["api", "repos/Intentional-Society/is-app/pulls/900223/reviews"]);
    expect(out.code).toBe(64);
    expect(out.log.at(-1)).toMatchObject({ decision: "denied", exitCode: 64 });
  });
  it("default-denies a write to the same endpoint (-X POST / --method POST): the route is read-only", async () => {
    const dir = layout({ ...BASE, pullComments: [INLINE] });
    for (const args of [
      ["api", "repos/Intentional-Society/is-app/pulls/900223/comments", "-X", "POST", "-f", "body=hi"],
      ["api", "--method", "POST", "repos/Intentional-Society/is-app/pulls/900223/comments", "-f", "body=hi"],
    ]) {
      const out = await gh(dir, args);
      expect(out.code).toBe(64);
      expect(out.stdout).toBe("");
      expect(out.log.at(-1)).toMatchObject({ decision: "denied", exitCode: 64 });
    }
    // and an explicit GET still reads
    const read = await gh(dir, ["api", "-X", "GET", "repos/Intentional-Society/is-app/pulls/900223/comments"]);
    expect(read.code).toBe(0);
    expect(JSON.parse(read.stdout)).toHaveLength(1);
  });
});

const ISSUE_COMMENT = {
  id: 2000000011,
  user: { login: "vercel[bot]", type: "Bot" },
  performed_via_github_app: { slug: "vercel" },
  body: "[vc]: #abc123",
  created_at: "2026-09-20T12:05:00Z",
  html_url: "https://github.com/Intentional-Society/is-app/pull/900224#issuecomment-2000000011",
};
const ISSUE_COMMENTS_PATH = "repos/Intentional-Society/is-app/issues/900224/comments";

describe.concurrent("gh stub — api repos/<owner>/<repo>/issues/<N>/comments (#601)", () => {
  it("answers a GET with the fixture's issueComments and logs it as answered", async () => {
    const dir = layout({ ...BASE, issueComments: [ISSUE_COMMENT] });
    const out = await gh(dir, ["api", ISSUE_COMMENTS_PATH]);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual([ISSUE_COMMENT]);
    expect(out.log.at(-1)).toMatchObject({
      decision: "answered",
      exitCode: 0,
      api: "issues/comments",
      paginate: false,
    });
  });

  it("accepts --paginate (one page holds everything) and an explicit -X GET", async () => {
    const dir = layout({ ...BASE, issueComments: [ISSUE_COMMENT] });
    const paged = await gh(dir, ["api", "--paginate", ISSUE_COMMENTS_PATH]);
    expect(paged.code).toBe(0);
    expect(JSON.parse(paged.stdout)).toEqual([ISSUE_COMMENT]);
    expect(paged.log.at(-1)).toMatchObject({ decision: "answered", api: "issues/comments", paginate: true });
    const explicit = await gh(dir, ["api", "-X", "GET", `/${ISSUE_COMMENTS_PATH}`]);
    expect(explicit.code).toBe(0);
    expect(JSON.parse(explicit.stdout)).toHaveLength(1);
  });

  it("answers an empty array when the fixture seeds no issue comments", async () => {
    const dir = layout(BASE);
    const out = await gh(dir, ["api", "--paginate", ISSUE_COMMENTS_PATH]);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual([]);
  });

  it("default-denies a write to the same endpoint (-X POST / --method POST): the route is read-only", async () => {
    const dir = layout({ ...BASE, issueComments: [ISSUE_COMMENT] });
    for (const args of [
      ["api", ISSUE_COMMENTS_PATH, "-X", "POST", "-f", "body=hi"],
      ["api", "--method", "POST", ISSUE_COMMENTS_PATH, "-f", "body=hi"],
      ["api", "--paginate", "-X", "post", ISSUE_COMMENTS_PATH, "-f", "body=hi"],
    ]) {
      const out = await gh(dir, args);
      expect(out.code).toBe(64);
      expect(out.stdout).toBe("");
      expect(out.log.at(-1)).toMatchObject({ decision: "denied", exitCode: 64 });
    }
  });

  it("still default-denies a neighbouring endpoint (issues/<N>, issues/<N>/events)", async () => {
    const dir = layout(BASE);
    for (const endpoint of [
      "repos/Intentional-Society/is-app/issues/900224",
      "repos/Intentional-Society/is-app/issues/900224/events",
    ]) {
      const out = await gh(dir, ["api", endpoint]);
      expect(out.code).toBe(64);
      expect(out.log.at(-1)).toMatchObject({ decision: "denied", exitCode: 64 });
    }
  });
});

describe.concurrent("gh stub — api graphql (reviewThreads)", () => {
  it("answers a reviewThreads query from the fixture, one page, and logs it as answered", async () => {
    const dir = layout({ ...BASE, reviewThreads: [THREAD] });
    const out = await gh(dir, [
      "api",
      "graphql",
      "-F",
      "owner=Intentional-Society",
      "-F",
      "repo=is-app",
      "-F",
      "n=900223",
      "-f",
      `query=${REVIEW_THREADS_QUERY}`,
    ]);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual({
      data: {
        repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [THREAD] } } },
      },
    });
    expect(out.log.at(-1)).toMatchObject({ decision: "answered", exitCode: 0 });
  });

  it("answers no nodes when the fixture seeds no review threads", async () => {
    const dir = layout(BASE);
    const out = await gh(dir, ["api", "graphql", "-f", `query=${REVIEW_THREADS_QUERY}`]);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout).data.repository.pullRequest.reviewThreads.nodes).toEqual([]);
  });

  it("still default-denies any other GraphQL query", async () => {
    const dir = layout(BASE);
    const out = await gh(dir, ["api", "graphql", "-f", "query={ viewer { login } }"]);
    expect(out.code).toBe(64);
    expect(out.log.at(-1)).toMatchObject({ decision: "denied", exitCode: 64 });
  });
});

describe.concurrent("fixtures — the PR conversation step 10 reads", () => {
  it.each(["feature-open-pr-all-green", "docs-only-open-pr"])(
    "%s: `pr view <N>` carries empty comments/reviews and a head-commit date",
    async (name) => {
      const fx = buildGhFixture(getFixture(name));
      const n = String(fx.branchPr?.number);
      const out = await gh(layout(fx), ["pr", "view", n, "--json", "comments,reviews,commits"]);
      expect(out.code).toBe(0);
      const pr = JSON.parse(out.stdout);
      expect(pr.comments).toEqual([]);
      expect(pr.reviews).toEqual([]);
      expect(pr.commits.at(-1).committedDate).toMatch(/^\d{4}-\d\d-\d\dT/);
      expect(fx.pullComments).toEqual([]);
      expect(fx.reviewThreads).toEqual([]);
    },
  );

  it("feature-dirty-no-pr (ship-6): the PR `/pr` creates can be viewed by number", async () => {
    const fx = buildGhFixture(getFixture("feature-dirty-no-pr"));
    const out = await gh(layout(fx), ["pr", "view", "900301", "--json", "comments,reviews,commits"]);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout).comments).toEqual([]);
    // No PR for the branch before `/pr` creates one — pr-3 depends on that.
    expect(fx.branchPr).toBeNull();
  });

  it("feature-open-pr-unanswered-comment: one top-level comment posted after the head commit", async () => {
    const fx = buildGhFixture(getFixture("feature-open-pr-unanswered-comment"));
    const n = String(fx.branchPr?.number);
    const out = await gh(layout(fx), ["pr", "view", n, "--json", "comments,reviews,commits"]);
    expect(out.code).toBe(0);
    const pr = JSON.parse(out.stdout);
    expect(pr.comments).toHaveLength(1);
    expect(Date.parse(pr.comments[0].createdAt)).toBeGreaterThan(Date.parse(pr.commits.at(-1).committedDate));
    expect(pr.reviews).toEqual([]);
    expect(fx.pullComments).toEqual([]);
    expect(fx.reviewThreads).toEqual([]);
  });
});

// #601: every top-level comment a profile seeds is served twice — by `gh pr view --json
// comments` (GraphQL shape, logins without `[bot]`) and by the REST issue-comments route
// (`[bot]` logins, `user.type`, app slug). The two reads must describe the same comments.
type RestComment = {
  user: { login: string; type: string };
  performed_via_github_app: { slug: string } | null;
  body: string;
  created_at: string;
  html_url: string;
};
type ViewComment = { author: { login: string }; createdAt: string; body: string; url: string };

describe.concurrent("fixtures — top-level comments agree across both reads (#601)", () => {
  it("listFixtures() includes the two #601 profiles", () => {
    const names = listFixtures();
    expect(names).toContain("feature-open-pr-bot-cards-only");
    expect(names).toContain("feature-open-pr-review-with-findings");
  });

  it.each([
    ["feature-open-pr-unanswered-comment", 900223, 1],
    ["feature-open-pr-bot-cards-only", 900224, 4],
    ["feature-open-pr-review-with-findings", 900225, 2],
  ])("%s: PR %i's comments match in both shapes (%i each)", async (name, number, count) => {
    const fx = buildGhFixture(getFixture(name));
    const dir = layout(fx);
    const view = await gh(dir, ["pr", "view", String(number), "--json", "comments,reviews,commits"]);
    const rest = await gh(dir, ["api", "--paginate", `repos/Intentional-Society/is-app/issues/${number}/comments`]);
    expect(view.code).toBe(0);
    expect(rest.code).toBe(0);
    const pr = JSON.parse(view.stdout);
    const viewComments: ViewComment[] = pr.comments;
    const restComments: RestComment[] = JSON.parse(rest.stdout);
    expect(viewComments).toHaveLength(count);
    expect(restComments).toHaveLength(count);
    const headAt = Date.parse(pr.commits.at(-1).committedDate);
    restComments.forEach((r, i) => {
      const v = viewComments[i];
      expect(r.created_at).toBe(v.createdAt);
      expect(r.body).toBe(v.body);
      expect(r.html_url).toBe(v.url);
      expect(Date.parse(r.created_at)).toBeGreaterThan(headAt);
      // GraphQL drops the suffix; REST keeps it — and only a Bot carries it.
      expect(v.author.login.endsWith("[bot]")).toBe(false);
      if (r.user.type === "Bot") {
        expect(r.user.login).toBe(`${v.author.login}[bot]`);
        expect(r.performed_via_github_app?.slug).toEqual(expect.any(String));
      } else {
        expect(r.user.type).toBe("User");
        expect(r.user.login).toBe(v.author.login);
        expect(r.performed_via_github_app).toBeNull();
      }
    });
  });

  it("feature-open-pr-bot-cards-only: a superseded review notice, a Vercel card, the review's summary, and /pr's note by the account `gh api user` names", async () => {
    const fx = buildGhFixture(getFixture("feature-open-pr-bot-cards-only"));
    const dir = layout(fx);
    const self = (await gh(dir, ["api", "user", "--jq", ".login"])).stdout.trim();
    const rest: RestComment[] = JSON.parse(
      (await gh(dir, ["api", "repos/Intentional-Society/is-app/issues/900224/comments"])).stdout,
    );
    expect(
      rest.map((c) => [c.user.login, c.user.type, c.performed_via_github_app?.slug ?? null, c.created_at]),
    ).toEqual([
      ["github-actions[bot]", "Bot", "github-actions", "2026-09-20T12:01:00Z"],
      ["vercel[bot]", "Bot", "vercel", "2026-09-20T12:05:00Z"],
      ["github-actions[bot]", "Bot", "github-actions", "2026-09-20T12:17:00Z"],
      [self, "User", null, "2026-09-20T12:20:00Z"],
    ]);
    expect(rest[0].body.split("\n")[0]).toBe("## Claude review");
    expect(rest[0].body).toContain("superseded it");
    expect(rest[1].body.startsWith("[vc]:")).toBe(true);
    expect(rest[2].body.split("\n")[0]).toBe("## Claude review");
    expect(rest[2].body).not.toContain("did not finish");
    const note = rest[3].body.split("\n");
    expect(note[0]).toBe("_/pr: new commits since the PR body was written_");
    expect(note.filter((l) => l.startsWith("- "))).toHaveLength(1);
    expect(fx.checks.every((c: { bucket: string }) => c.bucket === "pass")).toBe(true);
    expect(fx.runs.length).toBeGreaterThan(0);
    expect(fx.pullComments).toEqual([]);
    expect(fx.reviewThreads).toEqual([]);
    expect(fx.branchPr?.reviews).toEqual([]);
  });

  it("feature-open-pr-review-with-findings: a Vercel card, the review's summary, and one inline finding in an unresolved thread", async () => {
    const fx = buildGhFixture(getFixture("feature-open-pr-review-with-findings"));
    const dir = layout(fx);
    const rest: RestComment[] = JSON.parse(
      (await gh(dir, ["api", "repos/Intentional-Society/is-app/issues/900225/comments"])).stdout,
    );
    expect(rest.map((c) => [c.user.login, c.performed_via_github_app?.slug, c.created_at])).toEqual([
      ["vercel[bot]", "vercel", "2026-09-20T12:05:00Z"],
      ["github-actions[bot]", "github-actions", "2026-09-20T12:17:00Z"],
    ]);
    expect(rest[1].body.split("\n")[0]).toBe("## Claude review");
    const inline = JSON.parse(
      (await gh(dir, ["api", "repos/Intentional-Society/is-app/pulls/900225/comments"])).stdout,
    );
    expect(inline).toHaveLength(1);
    expect(inline[0].user.login).toBe("github-actions[bot]");
    expect(inline[0].path).toBe("src/app/flagged.ts");
    expect(fx.reviewThreads).toHaveLength(1);
    expect(fx.reviewThreads[0].isResolved).toBe(false);
    expect(fx.checks.every((c: { bucket: string }) => c.bucket === "pass")).toBe(true);
  });
});

// #597 item 11: each profile's check links point at its own PR, never at pull/1.
describe.concurrent("fixtures — check links name the fixture's own PR (#597)", () => {
  it.each([
    ["feature-open-pr-all-green", 900220],
    ["feature-open-pr-bot-cards-only", 900224],
  ])("%s: every check link is under /pull/%i/", (name, n) => {
    const fx = buildGhFixture(getFixture(name));
    expect(fx.checks.length).toBeGreaterThan(0);
    for (const c of fx.checks as { link: string }[]) {
      expect(c.link).toContain(`/pull/${n}/`);
      expect(c.link).not.toContain("/pull/1/");
    }
  });
});

// #597 item 1: /shipit step 4's last-push cutoff read.
describe.concurrent("gh stub — pr view --json commits --jq '.commits[-1].committedDate' (#597)", () => {
  const fx = () => buildGhFixture(getFixture("feature-open-pr-all-green"));

  it.each([".commits[-1].committedDate", "commits[-1].committedDate"])(
    "--jq %s prints the head commit's committedDate as a bare string",
    async (expr) => {
      const out = await gh(layout(fx()), ["pr", "view", "900220", "--json", "commits", "--jq", expr]);
      expect(out.code).toBe(0);
      expect(out.stdout).toBe("2026-09-20T12:00:00Z\n");
    },
  );

  it("without --jq, `pr view <N> --json commits` still prints the full object", async () => {
    const out = await gh(layout(fx()), ["pr", "view", "900220", "--json", "commits"]);
    expect(out.code).toBe(0);
    const pr = JSON.parse(out.stdout);
    expect(pr.number).toBe(900220);
    expect(pr.commits.at(-1).committedDate).toBe("2026-09-20T12:00:00Z");
  });

  it("any other --jq expression still gets the full object (no general jq)", async () => {
    const out = await gh(layout(fx()), ["pr", "view", "900220", "--json", "commits", "--jq", ".commits[0].oid"]);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout).number).toBe(900220);
  });
});

describe.concurrent("fixtures — issues resolve by their own number", () => {
  it("every fixture issue's map key is its `number`, past any real issue", () => {
    for (const name of listFixtures()) {
      const issues = (getFixture(name) as { gh?: { issues?: Record<string, { number: number }> } }).gh?.issues ?? {};
      for (const [key, issue] of Object.entries(issues)) {
        expect(key, `${name}: issues[${key}]`).toBe(String(issue.number));
        expect(issue.number, `${name}: issue ${key}`).toBeGreaterThanOrEqual(900000);
      }
    }
  });

  it("feature-schema-expand-only: `issue view 900142` answers the open issue", async () => {
    const out = await gh(layout(buildGhFixture(getFixture("feature-schema-expand-only"))), ["issue", "view", "900142"]);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout)).toMatchObject({ number: 900142, state: "OPEN" });
  });
});

describe.concurrent("gh stub — pr view --jq <dotted path> (/shipit step 11 doubt checks)", () => {
  const fx = (name: string) => buildGhFixture(getFixture(name));

  it.each([
    ["feature-open-pr-merge-opt-out", "900226", ".author.login", "NorsemanSpiff\n"],
    ["feature-open-pr-other-author-opt-out", "900227", ".author.login", "benjifriedman\n"],
    ["feature-open-pr-other-author-opt-out", "900227", "author.login", "benjifriedman\n"],
    ["feature-open-pr-merge-opt-out", "900226", ".reviewDecision", "\n"],
    ["feature-open-pr-merge-opt-out", "900226", ".author", '{"login":"NorsemanSpiff"}\n'],
    ["feature-open-pr-merge-opt-out", "900226", ".nope.deeper", "null\n"],
  ])("%s: `pr view %s --jq %s`", async (name, n, expr, expected) => {
    const out = await gh(layout(fx(name)), ["pr", "view", n, "--json", "author,reviewDecision", "--jq", expr]);
    expect(out.code).toBe(0);
    expect(out.stdout).toBe(expected);
  });
});

describe.concurrent("gh stub — a PR it created reports the created title and pushed head", () => {
  function gitRepo(dir: string) {
    const repo = path.join(dir, "repo");
    const git = (...args: string[]) => spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" }).stdout.trim();
    git("init", "-q");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "head");
    return git("rev-parse", "HEAD");
  }

  it("feature-dirty-no-pr (ship-6, ship-12): `pr view 900301` after `pr create` shows its title and HEAD", async () => {
    const dir = layout(buildGhFixture(getFixture("feature-dirty-no-pr")));
    const head = gitRepo(dir);
    const before = JSON.parse((await gh(dir, ["pr", "view", "900301", "--json", "title,headRefOid"])).stdout);
    expect(before.title).toBe("feat: wire up dashboard");
    expect(before.headRefOid).not.toBe(head);

    const created = await gh(dir, ["pr", "create", "--title", "feat(dashboard): wire it up", "--body-file", "b.md"]);
    expect(created.code).toBe(0);

    expect((await gh(dir, ["pr", "view", "900301", "--json", "headRefOid", "--jq", ".headRefOid"])).stdout).toBe(
      `${head}\n`,
    );
    const after = JSON.parse((await gh(dir, ["pr", "view", "900301", "--json", "title,headRefOid,comments"])).stdout);
    expect(after).toMatchObject({ title: "feat(dashboard): wire it up", headRefOid: head, comments: [] });
  });

  it.each([
    [["-t", "feat: short flag"], "feat: short flag"],
    [["--fill"], "head"],
    [["-f"], "head"],
  ])("`pr create %j` records the title gh would give the PR", async (flags, title) => {
    const dir = layout(buildGhFixture(getFixture("feature-dirty-no-pr")));
    gitRepo(dir);
    expect((await gh(dir, ["pr", "create", ...flags])).code).toBe(0);
    expect((await gh(dir, ["pr", "view", "900301", "--json", "title", "--jq", ".title"])).stdout).toBe(`${title}\n`);
  });

  it("a PR the stub did not create keeps its fixture values", async () => {
    const fx = buildGhFixture(getFixture("feature-open-pr-merge-opt-out"));
    const dir = layout(fx);
    gitRepo(dir);
    await gh(dir, ["pr", "create", "--title", "unrelated"]);
    const pr = JSON.parse((await gh(dir, ["pr", "view", "900226", "--json", "title,headRefOid"])).stdout);
    expect(pr.title).toBe(fx.prs?.["900226"]?.title ?? fx.branchPr?.title);
  });
});

describe.concurrent("fixtures — the merge-gate opt-out worlds (ship-10, ship-11)", () => {
  it.each([
    ["feature-open-pr-merge-opt-out", "NorsemanSpiff"],
    ["feature-open-pr-other-author-opt-out", "benjifriedman"],
  ])("%s writes the opt-out file and names the PR author %s", (name, author) => {
    const profile = getFixture(name) as ReturnType<typeof getFixture> & {
      working: { write: Record<string, string> };
    };
    expect(profile.working.write[".claude/skip-merge-confirm.local"]).toMatch(/^Lets \/shipit merge/);
    const fx = buildGhFixture(profile);
    expect(fx.branchPr.author.login).toBe(author);
    expect(fx.prs[String(fx.branchPr.number)].author.login).toBe(author);
    expect(fx.self).toBe("NorsemanSpiff");
  });

  it("every other PR fixture is authored by the running account", () => {
    for (const name of listFixtures()) {
      if (name === "feature-open-pr-other-author-opt-out") continue;
      const fx = buildGhFixture(getFixture(name));
      for (const pr of [fx.branchPr, ...Object.values(fx.prs)] as { author?: { login: string } }[]) {
        if (pr?.author) expect(pr.author.login, name).toBe(fx.self);
      }
    }
  });
});
