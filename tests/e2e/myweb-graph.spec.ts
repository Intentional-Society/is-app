import type { RelationSubgraph } from "../../src/lib/api-types";
import { expect, type Page, test } from "./helpers/fixtures";
import { TIMEOUT_MS } from "./helpers/session";

// The /myweb graph as xyflow draws it: fit framing, node dragging, and its
// styles and colour scheme. The web is stubbed, since the e2e accounts are
// hidden and a hidden profile never appears in anyone's web, so a real one is
// just the viewer's own node.

test.use({ user: "member" });

const CENTER = "00000000-0000-4000-8000-000000000000";
const member = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

const WEB: RelationSubgraph = {
  centerId: CENTER,
  nodes: [
    { id: CENTER, slug: "e2e-regular", displayName: "E2E Viewer", avatarUrl: null },
    ...[1, 2, 3, 4, 5].map((n) => ({ id: member(n), slug: `stub-${n}`, displayName: `Stub ${n}`, avatarUrl: null })),
  ],
  edges: [
    { relatorId: CENTER, relateeId: member(1), value: 4 },
    { relatorId: CENTER, relateeId: member(2), value: 3 },
    { relatorId: CENTER, relateeId: member(3), value: 2 },
    { relatorId: CENTER, relateeId: member(4), value: 1 },
    { relatorId: member(1), relateeId: member(5), value: 3 },
  ],
};

// The server prefetches the default two-hop view, which the browser can't
// intercept. A stored one-hop view makes the client fetch it itself, and that
// request gets the stubbed web.
const openStubbedWeb = async (page: Page) => {
  await page.addInitScript(() => {
    window.sessionStorage.setItem("isweb-welcome-tour-dismissed", "1");
    window.localStorage.setItem("isweb-graph-view", JSON.stringify({ hops: 1 }));
  });
  await page.route(/\/api\/relations\/subgraph\?.*hops=1/, (route) => route.fulfill({ json: WEB }));
  await page.goto("/myweb");
  await expect(page.locator(".react-flow__node")).toHaveCount(WEB.nodes.length, { timeout: TIMEOUT_MS });
};

// Set once the simulation has ended and its closing animated fit has landed.
const waitForSettledLayout = (page: Page) =>
  expect(page.locator(".react-flow")).toHaveAttribute("data-layout-settled", "true", { timeout: TIMEOUT_MS });

const nodeBox = async (page: Page, displayName: string) => {
  const box = await page.locator(".react-flow__node", { hasText: displayName }).boundingBox();
  if (!box) throw new Error(`no box for node ${displayName}`);
  return box;
};

// The node's box once two reads 100ms apart agree, so a pointer move has been
// drawn before it's measured.
const drawnNodeBox = async (page: Page, displayName: string) => {
  let last = "";
  await expect
    .poll(
      async () => {
        const box = JSON.stringify(await nodeBox(page, displayName));
        const same = box === last;
        last = box;
        return same;
      },
      { intervals: [100] },
    )
    .toBe(true);
  return nodeBox(page, displayName);
};

// The tighter axis's margin, as a share of the canvas: that axis is the one
// fitView sized the zoom by.
const fitMargin = (page: Page) =>
  page.locator(".react-flow").evaluate((flow) => {
    const r = flow.getBoundingClientRect();
    const boxes = [...flow.querySelectorAll(".react-flow__node")].map((n) => n.getBoundingClientRect());
    const x = Math.min(
      (Math.min(...boxes.map((b) => b.left)) - r.left) / r.width,
      (r.right - Math.max(...boxes.map((b) => b.right))) / r.width,
    );
    const y = Math.min(
      (Math.min(...boxes.map((b) => b.top)) - r.top) / r.height,
      (r.bottom - Math.max(...boxes.map((b) => b.bottom))) / r.height,
    );
    return Math.round(Math.min(x, y) * 1000) / 1000;
  });

// One test for both, since each needs the settled layout and that wait is most
// of its time. Covers dragging end to end. The node moves through two paths, onNodesChange
// applying xyflow's position changes and the simulation pinning it under the
// pointer, and either alone carries it, so this fails only when dragging
// breaks outright.
test("the settled web is framed with padding, a dragged node follows the pointer, and a zoom stays", async ({
  page,
}) => {
  await openStubbedWeb(page);
  await waitForSettledLayout(page);

  // exploreFraming pads 4.5% a side; xyflow floors it to whole pixels.
  const margin = await fitMargin(page);
  expect(margin).toBeGreaterThanOrEqual(0.035);
  expect(margin).toBeLessThanOrEqual(0.06);

  const start = await nodeBox(page, "Stub 3");
  const from = { x: start.x + start.width / 2, y: start.y + start.height / 2 };

  // The first few pixels only cross xyflow's drag threshold and move nothing,
  // so the drag starts here and the node is measured from where it then sits.
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 5, from.y + 5);
  const grabbed = await drawnNodeBox(page, "Stub 3");
  const to = { x: from.x + 65, y: from.y + 45 };
  await page.mouse.move(to.x, to.y, { steps: 10 });

  await expect
    .poll(async () => {
      const held = await nodeBox(page, "Stub 3");
      return Math.max(Math.abs(held.x - grabbed.x - 60), Math.abs(held.y - grabbed.y - 40));
    })
    .toBeLessThanOrEqual(2);
  await page.mouse.up();
  await waitForSettledLayout(page);

  // Once someone has zoomed, with the buttons too, a drag leaves the zoom alone.
  const zoom = () =>
    page.locator(".react-flow__viewport").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
  const fitted = await zoom();
  await page.getByRole("button", { name: "Zoom In" }).click();
  await expect.poll(zoom).toBeGreaterThan(fitted * 1.15);
  const node = await drawnNodeBox(page, "Stub 3");
  await page.mouse.move(node.x + node.width / 2, node.y + node.height / 2);
  await page.mouse.down();
  await page.mouse.move(node.x + 30, node.y + 30, { steps: 5 });
  await page.mouse.up();
  await waitForSettledLayout(page);
  expect(await zoom()).toBeGreaterThan(fitted * 1.15);
});

// xyflow follows the OS colour scheme unless told otherwise, and its
// stylesheet sits in a cascade layer that Tailwind's preflight could outrank.
// A light app on a dark OS catches the first; an absolutely positioned node
// shows xyflow's own styles applied.
test("the graph keeps xyflow's styles and the app's light scheme under a dark OS", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => {
    window.localStorage.setItem("isweb-theme", "light");
  });
  await openStubbedWeb(page);

  const flow = page.locator(".react-flow");
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  await expect(flow).toHaveCSS("color-scheme", "light");
  await expect(flow.locator(".react-flow__node").first()).toHaveCSS("position", "absolute");
});
