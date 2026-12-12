// Renders each <section> of mockups.html to <id>.png in this folder.
// Run from the repo root: node docs/design-profile-fields/render-mockups.cjs
// Needs Playwright's Chromium (`npx playwright install chromium`).
const path = require("node:path");
const { chromium } = require("playwright");

const dir = __dirname;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`file://${path.join(dir, "mockups.html")}`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const ids = await page.$$eval("section.screen", (sections) => sections.map((s) => s.id));
  for (const id of ids) {
    await page.locator(`#${id}`).screenshot({ path: path.join(dir, `${id}.png`) });
    process.stdout.write(`wrote ${id}.png\n`);
  }
  await browser.close();
})().catch((err) => {
  process.stderr.write(`${err.stack ?? err}\n`);
  process.exit(1);
});
