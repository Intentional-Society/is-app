import { expect, test } from "./helpers/fixtures";
import { TIMEOUT_MS } from "./helpers/session";

// A wish's whole life on /wishes, as its author. The `member` reset deletes
// the account's wishes, so a retry starts from an empty tree. Reactions and
// comments from other members need a second account; functional tests cover
// them.

test.use({ user: "member" });

test("a member makes a wish, comments on it, archives, reopens and deletes it", async ({ page, account }) => {
  const title = `Learn to sail ${account.key}`;

  // In from the home page, so the click lands on a hydrated /wishes.
  await page.goto("/");
  await page.getByRole("link", { name: /^Wishes/ }).click();
  await page.waitForURL((u) => u.pathname === "/wishes", { timeout: TIMEOUT_MS });
  await expect(page.getByText("No wishes yet. Make one!")).toBeVisible();

  await page.getByRole("button", { name: /Make a wish/ }).click();
  await page.getByLabel("Title").fill(title);
  await page.getByLabel(/Description/).fill("Written by the e2e suite");
  await page.getByRole("button", { name: "Save wish" }).click();

  // The tree is the default view; the new wish hangs on it.
  const tree = page.getByRole("group", { name: "Wishing Tree" });
  await tree.getByRole("button", { name: title }).click();
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog.getByText("Written by the e2e suite")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Love it!/ })).toBeDisabled();

  await dialog.getByRole("textbox", { name: "Comment" }).fill("A note to self");
  await dialog.getByRole("button", { name: "Post" }).click();
  await expect(dialog.getByText("A note to self")).toBeVisible();
  await dialog.getByRole("button", { name: "Delete comment" }).click();
  await dialog.getByRole("button", { name: "Yes, delete comment" }).click();
  await expect(dialog.getByText("A note to self")).toBeHidden();

  await dialog.getByRole("button", { name: "Archive" }).click();
  await expect(dialog).toBeHidden();
  const past = page.getByRole("region", { name: "Past / Fulfilled Wishes" });
  await past.getByRole("button", { name: `${title} — open details` }).click();
  await dialog.getByRole("button", { name: "Reopen" }).click();
  await expect(past).toBeHidden();

  await tree.getByRole("button", { name: title }).click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete anyway" }).click();
  await expect(page.getByText("No wishes yet. Make one!")).toBeVisible();

  await page.reload();
  await expect(page.getByText("No wishes yet. Make one!")).toBeVisible();
});
