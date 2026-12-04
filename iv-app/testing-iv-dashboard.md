# Testing the IV Dashboard

How to check the placeholder IV dashboard (`/iv`) works: the page lives in `src/app/iv/page.tsx`, and the "IV Dashboard" menu link in `src/components/site-header.tsx`.

## 1. Automated tests

From the repo root, with Docker Desktop running:

```bash
npm test
```

This runs, in order: Biome lint/format checks, the TypeScript type check, the Vitest functional tests, and the Playwright end-to-end tests in a headless browser. It takes a few minutes. Success ends with a line like `42 passed`.

No test is written for `/iv` yet. `npm test` proves the change didn't break anything else, and that the new page compiles and passes lint. It does not prove the page looks right, so do the manual check below as well.

## 2. Manual check on your machine

1. Make sure Docker Desktop is running.
2. Get the branch and start the app:

   ```bash
   git fetch origin
   git switch IV-setup
   npm run dev
   ```

3. In a second terminal, load test data (only needed once per database):

   ```bash
   npm run seed:dev
   ```

4. Sign in with a fake local account. Your real IS account does not exist on your machine.
   - Go to http://localhost:3000/signin
   - Enter `aria.chen@example.com`, leave the password blank, and click **Send sign-in link**
   - Open http://localhost:54324 (Inbucket, the local email inbox), open the email and click the link

5. Open http://localhost:3000/iv, or open the ☰ menu (top right) and click **IV Dashboard**.

**What you should see:**

- The heading "Intentional Ventures" and "Welcome, Aria Chen." under it
- Three sections, **Projects**, **Funds** and **Members**, each with two cards
- Cards marked "Placeholder" don't respond to clicks
- **Member directory** under Members does respond, and opens the member list

**Also try:**

- **Signed out:** sign out from the menu, then visit http://localhost:3000/iv. You should land on the sign-in page.
- **Narrow screen:** make the browser window narrow (or use your browser's phone view). The cards should stack in one column.
- **Dark mode:** toggle the sun/moon icon in the menu. The text and cards should stay readable.

## 3. Check the preview deployment

Every push to GitHub builds a preview copy of the site on Vercel. Once a pull request is open, its page on GitHub links to that preview. Repeat the checks from step 2 there. The preview uses the real production database, so sign in with your real IS account.

## Known gaps

- Any signed-in member can open `/iv` and see the menu link. The page isn't yet limited to IV members.
- All cards except Member directory are static placeholders, with no real projects, funds or IV member data.
- No automated test covers `/iv` yet.
