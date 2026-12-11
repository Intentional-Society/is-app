# Testing the IV Dashboard

How to check the placeholder IV dashboard (`/iv`) works: the page lives in `src/app/iv/page.tsx`, and the "IV Dashboard" menu link in `src/components/site-header.tsx`.

**Who can see it:** only current participants of the **Intentional Ventures** program (slug `intentional-ventures`, at `/programs/intentional-ventures`). Everyone else gets no menu link and a "page not found" at `/iv`. Admins get no exception: an admin who isn't a participant doesn't see it either. Admins add or remove participants on the program's page under **Admin dashboard → Programs**. The check lives in `src/server/iv.ts`.

## 1. Automated tests

From the repo root, with Docker Desktop running:

```bash
npm test
```

This runs, in order: Biome lint/format checks, the TypeScript type check, the Vitest functional tests, and the Playwright end-to-end tests in a headless browser. It takes a few minutes. Success ends with a line like `42 passed`.

The IV-specific tests are:

- `tests/functional/server/api-me.test.ts` ("isIvParticipant"): a current participant counts; someone who left the program doesn't; nobody does while the program is archived.
- `tests/functional/client/site-header.test.tsx`: the menu shows "IV Dashboard" to a participant and hides it from everyone else, admins included.

The tests don't check how the page looks, so do the manual check below as well.

## 2. Manual check on your machine

1. Make sure Docker Desktop is running.
2. Get the branch and start the app:

   ```bash
   git fetch origin
   git switch -c test-iv-dashboard origin/main
   npm run dev
   ```

3. In a second terminal, load test data. Run it again if you seeded before this change, so the Intentional Ventures program gets added:

   ```bash
   npm run seed:dev
   ```

   The seed creates the Intentional Ventures program and makes Aria Chen a participant.

4. Sign in with a fake local account. Your real IS account does not exist on your machine.
   - Go to http://localhost:3000/signin
   - Enter `aria.chen@example.com`, leave the password blank, and click **Send sign-in link**
   - Open http://localhost:54324 (Inbucket, the local email inbox), open the email and click the link

5. Open the ☰ menu (top right) and click **IV Dashboard**, or go to http://localhost:3000/iv.

**What you should see:**

- The heading "Intentional Ventures" and "Welcome, Aria Chen." under it
- Three sections, **Projects**, **Funds** and **Members**, each with two cards
- Cards marked "Placeholder" don't respond to clicks
- **Member directory** under Members does respond, and opens the member list

**Check that it's hidden from everyone else:**

- **Not a participant:** sign out, then sign in as `marcus.webb@example.com` the same way. The menu has no "IV Dashboard" link, and http://localhost:3000/iv shows "page not found".
- **Left the program:** as Aria, go to **Programs → Intentional Ventures** and click **Leave program**, then **Yes, leave program**. Reload: the menu link is gone and `/iv` shows "page not found". Click **Join program** to get it back. If the button says "Signups closed", add Aria back under **Admin dashboard → Programs → Intentional Ventures**. (Aria is a local admin.)
- **Signed out:** sign out, then visit http://localhost:3000/iv. You should land on the sign-in page.

**Also try:**

- **Narrow screen:** make the browser window narrow (or use your browser's phone view). The cards should stack in one column.
- **Dark mode:** toggle the sun/moon icon in the menu. The text and cards should stay readable.

## 3. Check the preview deployment

Every push to GitHub builds a preview copy of the site on Vercel. Once a pull request is open, its page on GitHub links to that preview. The preview uses the real production database, so sign in with your real IS account. You'll only see the dashboard if that account is a participant of the real Intentional Ventures program. Repeat the checks from step 2 there.

## Known gaps

- All cards except Member directory are static placeholders, with no real projects, funds or IV participant data.
- If the Intentional Ventures program has signups open, any member can join it from the Programs page and so gain access. Keep signups closed and have an admin add participants if access should be invitation-only.
- No end-to-end (browser) test covers `/iv` yet.
