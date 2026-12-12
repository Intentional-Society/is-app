# Setting up `men` (laptop) for is-app

2026-12-12. To-do list for bringing the `men` checkout in line with the server checkout.

## Playwright Chromium

`npm test` and `npm run test:e2e` need the Chromium build that the checkout's Playwright version expects. After a pull that bumps Playwright, Playwright fails with `Executable doesn't exist at …/ms-playwright/chromium_headless_shell-<N>/…`.

From the is-app checkout:

```sh
git fetch
git switch main            # or the branch you're working on, e.g. Profile-Fields
npm install
npx playwright install chromium   # or: npm run setup (also does this)
```

On 2026-12-12 this installed Chrome Headless Shell 159 (`chromium_headless_shell-1255`). See `docs/setup-dev-machine.md` for the full machine setup.

- [ ] Done on `men`
