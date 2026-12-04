# Quick Start: Making Changes to the IV Platform

A guide for someone new to software development who wants to change the Intentional Ventures (IV) part of the IS Web App. It walks through the real steps used to add the placeholder IV dashboard at `/iv`, so you can follow the same path for your own change.

To test the dashboard itself, see [testing-iv-dashboard.md](testing-iv-dashboard.md). For what IV is meant to become, read the [PRD](intentional_ventures_iv_platform_prd.md).

---

## Words you'll see

| Word                  | Meaning                                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Repo**              | The project's folder of code, stored on GitHub (`Intentional-Society/is-app`). You work on a copy on your computer. |
| **Branch**            | Your own copy of the code to work in. `main` is the live version, so never work directly on it.                     |
| **Commit**            | A saved snapshot of your changes, with a short message saying what changed and why.                                 |
| **Push**              | Upload your commits from your computer to GitHub.                                                                   |
| **Pull request (PR)** | A request to merge your branch into `main`. Teammates review it there before it goes live.                          |
| **Preview**           | A temporary copy of the site, built from your branch, for testing before merging.                                   |
| **Terminal**          | The text window where you type commands such as `npm run dev`.                                                      |

**One rule to remember:** anything merged into `main` goes straight to the live site at app.intentionalsociety.org. That's why every change goes through a branch and a PR.

---

## Step 0: One-time setup

You do this once per computer. The full instructions are in [docs/setup-dev-machine.md](../docs/setup-dev-machine.md) and [docs/doc-local-setup.md](../docs/doc-local-setup.md). In short:

1. Install **Node.js 26**, **Docker Desktop**, **Git**, and the **GitHub CLI** (`gh`).
2. Sign in to GitHub from the terminal: `gh auth login`.
3. Ask a repo admin for **write access** to `Intentional-Society/is-app`. Without it, you can download the code but you can't upload your changes. (This is the "403 permission denied" error.) Check that it worked:

   ```bash
   gh api repos/Intentional-Society/is-app --jq '.permissions.push'
   ```

   It should print `true`.

4. Download the code and prepare it:

   ```bash
   git clone https://github.com/Intentional-Society/is-app.git
   cd is-app
   npm install
   npm run setup
   ```

**What's Docker for?** The app needs a database and a sign-in service. Docker runs private copies of them on your computer, so you can experiment without touching real member data. Docker Desktop just has to be open while you work.

---

## Step 1: Start a branch

Every change starts on a fresh branch made from the latest `main`. Give it a short name that says what you're doing, such as `iv-funds-card`:

```bash
git fetch origin
git switch -c iv-funds-card origin/main
```

`git fetch` downloads the latest code from GitHub. `git switch -c` creates your branch from it and moves you onto it.

---

## Step 2: Run the app

```bash
npm run dev
```

Open http://localhost:3000. To sign in, use a fake local account (see "Manual check" in [testing-iv-dashboard.md](testing-iv-dashboard.md)). Keep this terminal running. The page refreshes by itself when you save a file.

---

## Step 3: Find where things live

| You want to change…    | Look in                                                                |
| ---------------------- | ---------------------------------------------------------------------- |
| A page at `/something` | `src/app/something/page.tsx` (the folder name becomes the web address) |
| The IV dashboard       | `src/app/iv/page.tsx`                                                  |
| The IS home page       | `src/app/page.tsx`                                                     |
| The ☰ menu            | `src/components/site-header.tsx`                                       |
| Shared building blocks | `src/components/`                                                      |
| Database tables        | `src/server/schema.ts` (ask for help before changing this one)         |
| IV planning docs       | `iv-app/`                                                              |

Styling uses **Tailwind**: the look comes from the words in `className="..."`. For example, `rounded-xl border p-5` means rounded corners, a border, and padding. The fastest way to stay consistent is to copy a pattern from a page that already looks right.

---

## Step 4: Make the change

**What we did for the IV dashboard:**

1. Read the PRD and picked one piece: the customizable dashboard.
2. Opened the IS home page (`src/app/page.tsx`) to copy its look: heading, greeting, labeled sections, card grid.
3. Created `src/app/iv/page.tsx`. That one new file made the page exist at `/iv`.
4. Added the Projects, Funds and Members sections with placeholder cards.
5. Required sign-in with `requireUser()`, the shared check other signed-in pages use. Visitors who aren't signed in get sent to `/signin`.
6. Added an "IV Dashboard" link to the menu in `src/components/site-header.tsx`.
7. Limited both the page and the link to participants of the Intentional Ventures program (`src/server/iv.ts`). Anything merged goes live straight away, so an unfinished page for one group must stay hidden from everyone else.

**Working with Claude Code:** describe the outcome you want in plain words. For example: "Add a placeholder dashboard at /iv with cards for projects, funds and members, styled like the home page." Then read what it changed before moving on.

---

## Step 5: Test

```bash
npm test
```

Then click through your change in the browser (see [testing-iv-dashboard.md](testing-iv-dashboard.md)). Here are the problems we hit, and their fixes:

| Message                                                                 | Fix                                                                                                                              |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `package-lock.json is newer than node_modules`                          | Run `npm install`                                                                                                                |
| `Formatter would have printed the following content`                    | Code layout doesn't match the house style. Run `npx biome check --write .` and it fixes itself.                                  |
| `Executable doesn't exist ... npx playwright install`                   | Run `npx playwright install chromium`                                                                                            |
| `Type '"/iv"' is not assignable to type ...` when linking to a new page | The app keeps a list of valid page addresses, and it isn't updated yet. Run `npm run dev` or `npm run build` once to refresh it. |

---

## Step 6: Commit and push

In Claude Code, say **"commit this"**. It will:

- check what's changed and run the tests
- write a commit message for you to approve
- push the commit to GitHub

Messages follow the pattern `type(area): what changed`, for example `feat(iv): add placeholder IV dashboard at /iv`. Use `feat` for a new feature, `fix` for a bug fix, and `docs` for documentation.

Before each commit, a check runs on its own. It fixes formatting for you and adds the fixes to the commit, so you never need to fix layout by hand. It only stops a commit for a problem it can't fix itself (a lint error). If that happens, fix the line it names and commit again.

---

## Step 7: Open a pull request

In Claude Code, say **"open a PR"**. It drafts a title and description and asks who should review. Pick a teammate who knows the area. For IV that's Naryan (`nynysaf`), who wrote the PRD.

After the PR opens:

- GitHub runs the tests again on its own. Wait for the green checkmarks.
- Vercel builds a preview site. Its link appears on the PR page. Test your change there too.
- Your reviewer leaves comments. Make the fixes, commit and push again, and the PR updates itself.

Merging into `main`, which makes the change live, is a separate step. Type `/shipit` in Claude Code only when the reviewer approves and every check is green. Type exactly `/shipit`: `/ship` is a different, built-in Claude Code command that never merges.

---

## Where to get help

- Project conventions: [AGENTS.md](../AGENTS.md)
- How features move from idea to launch: [docs/strategy-feature-development.md](../docs/strategy-feature-development.md)
- Questions or feedback: devteam@mail.intentionalsociety.org
