import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  apiClient: {
    api: {
      wishes: {
        $get: vi.fn(),
        $post: vi.fn(),
        discover: { $get: vi.fn() },
        ":id": {
          $patch: vi.fn(),
          $delete: vi.fn(),
          reactions: { $get: vi.fn(), $post: vi.fn() },
          comments: { $get: vi.fn(), $post: vi.fn(), ":commentId": { $delete: vi.fn() } },
        },
      },
      members: { ":id": { wishes: { $get: vi.fn() } } },
    },
  },
}));

import { MemberWishesList } from "@/app/members/[id]/member-wishes";
import { DiscoverWishes } from "@/app/wishes/discover-wishes";
import { MyWishes } from "@/app/wishes/my-wishes";
import { WishDetailDialog } from "@/app/wishes/wish-detail-dialog";
import { apiClient } from "@/lib/api";
import type { DiscoverWish, Wish } from "@/lib/api-types";
import { WISH_ACTIVE_LIMIT } from "@/lib/wishes";

import { renderWithQuery, reply, testQueryClient } from "./helpers";

const api = apiClient.api;
const wishesGet = vi.mocked(api.wishes.$get);
const wishesPost = vi.mocked(api.wishes.$post);
const discoverGet = vi.mocked(api.wishes.discover.$get);
const wishPatch = vi.mocked(api.wishes[":id"].$patch);
const reactionsGet = vi.mocked(api.wishes[":id"].reactions.$get);
const reactionsPost = vi.mocked(api.wishes[":id"].reactions.$post);
const commentsGet = vi.mocked(api.wishes[":id"].comments.$get);
const commentsPost = vi.mocked(api.wishes[":id"].comments.$post);
const commentDelete = vi.mocked(api.wishes[":id"].comments[":commentId"].$delete);
const memberWishesGet = vi.mocked(api.members[":id"].wishes.$get);

const ME = "11111111-1111-1111-1111-111111111111";
const FRIEND = "22222222-2222-2222-2222-222222222222";

const wish = (overrides: Partial<Wish> = {}): Wish => ({
  id: crypto.randomUUID(),
  authorId: ME,
  title: "A wish",
  description: null,
  status: "active",
  createdAt: "2026-12-01T12:00:00.000Z",
  updatedAt: "2026-12-01T12:00:00.000Z",
  reactionCount: 0,
  commentCount: 0,
  ...overrides,
});

const manyWishes = (n: number, status: Wish["status"] = "active") =>
  Array.from({ length: n }, (_, i) => wish({ title: `Wish ${i + 1}`, status }));

const discoverWish = (overrides: Partial<DiscoverWish> = {}): DiscoverWish => ({
  id: crypto.randomUUID(),
  title: "Their wish",
  description: null,
  createdAt: "2026-12-01T12:00:00.000Z",
  authorId: FRIEND,
  authorDisplayName: "Fern Friend",
  authorSlug: "fern",
  reactionCount: 0,
  commentCount: 0,
  ...overrides,
});

const NO_REACTIONS = { counts: { love: 0, me_too: 0, supportive: 0, help: 0 }, mine: [] };

beforeEach(() => {
  vi.clearAllMocks();
  reactionsGet.mockResolvedValue(reply(NO_REACTIONS));
  commentsGet.mockResolvedValue(reply({ comments: [] }));
});

describe("WishDetailDialog", () => {
  const renderDialog = (props: Partial<Parameters<typeof WishDetailDialog>[0]> = {}) =>
    renderWithQuery(
      <WishDetailDialog
        wish={{ id: "w1", title: "Plant an orchard", description: "Apples, mostly" }}
        currentUserId={ME}
        isOwnWish={false}
        open
        onClose={() => {}}
        {...props}
      />,
    );

  it("shows the counts, marks the viewer's own reactions, and toggles one", async () => {
    reactionsGet.mockResolvedValue(reply({ counts: { love: 2, me_too: 0, supportive: 1, help: 0 }, mine: ["love"] }));
    reactionsPost.mockResolvedValue(reply({ added: true }));
    const onMutate = vi.fn();
    renderDialog({ onMutate });

    expect(screen.getByRole("heading", { name: "Plant an orchard" })).toBeVisible();
    const love = await screen.findByRole("button", { name: /Love it!/ });
    await waitFor(() => expect(love).toBeEnabled());
    expect(love).toHaveAttribute("aria-pressed", "true");
    expect(love).toHaveTextContent("2");
    expect(screen.getByRole("button", { name: /Me too!/ })).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(screen.getByRole("button", { name: /Me too!/ }));
    await waitFor(() => expect(onMutate).toHaveBeenCalled());
    expect(reactionsPost).toHaveBeenCalledWith({ param: { id: "w1" }, json: { emoji: "me_too" } });
    expect(reactionsGet).toHaveBeenCalledTimes(2);
  });

  it("disables reactions on the viewer's own wish", async () => {
    renderDialog({ isOwnWish: true });
    await waitFor(() => expect(reactionsGet).toHaveBeenCalled());
    for (const button of screen.getAllByRole("button", { name: /Love it!|Me too!|Supportive|Let me help!/ })) {
      expect(button).toBeDisabled();
    }
  });

  it("lists comments, offers Delete only on the viewer's own, and posts a trimmed comment", async () => {
    commentsGet.mockResolvedValue(
      reply({
        comments: [
          {
            id: "c1",
            body: "Count me in",
            createdAt: "2026-12-02T00:00:00.000Z",
            authorId: FRIEND,
            authorDisplayName: "Fern Friend",
            authorSlug: "fern",
          },
          {
            id: "c2",
            body: "Thank you!",
            createdAt: "2026-12-03T00:00:00.000Z",
            authorId: ME,
            authorDisplayName: "Me",
            authorSlug: null,
          },
        ],
      }),
    );
    commentsPost.mockResolvedValue(reply({ comment: {} }, 201));
    renderDialog();

    expect(await screen.findByText("Count me in")).toBeVisible();
    expect(screen.getByRole("link", { name: "Fern Friend" })).toHaveAttribute("href", "/members/fern");
    expect(screen.getByRole("link", { name: "Me" })).toHaveAttribute("href", `/members/${ME}`);
    expect(screen.getAllByRole("button", { name: "Delete comment" })).toHaveLength(1);
    // Asks first.
    fireEvent.click(screen.getByRole("button", { name: "Delete comment" }));
    expect(screen.getByRole("button", { name: "Yes, delete comment" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    const box = screen.getByRole("textbox", { name: "Comment" });
    fireEvent.change(box, { target: { value: "  Me too  " } });
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(box).toHaveValue(""));
    expect(commentsPost).toHaveBeenCalledWith({ param: { id: "w1" }, json: { body: "Me too" } });
  });

  it("offers no second delete while a deleted comment is still listed", async () => {
    const mine = {
      id: "c1",
      body: "Mine",
      createdAt: "2026-12-02T00:00:00.000Z",
      authorId: ME,
      authorDisplayName: "Me",
    };
    commentsGet.mockResolvedValueOnce(reply({ comments: [mine] }));
    renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: "Delete comment" }));

    let refreshed = (_: never) => {};
    commentsGet.mockReturnValueOnce(new Promise<never>((resolve) => (refreshed = resolve)));
    commentDelete.mockResolvedValue(reply({ ok: true }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete comment" }));
    await waitFor(() => expect(commentsGet).toHaveBeenCalledTimes(2));
    await act(() => new Promise((resolve) => setTimeout(resolve)));
    expect(screen.getByText("Mine")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Delete comment" })).toBeNull();

    refreshed(reply({ comments: [] }));
    await waitFor(() => expect(screen.queryByText("Mine")).toBeNull());
  });

  it("shows an error when a comment fails to post, and keeps the draft", async () => {
    commentsPost.mockResolvedValue(reply({ error: "not_found" }, 404));
    renderDialog();
    const box = await screen.findByRole("textbox", { name: "Comment" });
    fireEvent.change(box, { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't post comment");
    expect(box).toHaveValue("Hello");
  });

  it("keeps a past wish's comments read-only and shows its status", async () => {
    renderDialog({ wish: { id: "w1", title: "Done", status: "fulfilled" } });
    await waitFor(() => expect(commentsGet).toHaveBeenCalled());
    expect(screen.getByText("Fulfilled ✓")).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Comment" })).toBeNull();
  });
});

describe("MyWishes", () => {
  const renderMine = (wishes: Wish[]) => {
    wishesGet.mockResolvedValue(reply({ wishes }));
    return renderWithQuery(<MyWishes currentUserId={ME} />);
  };
  const showList = async () => fireEvent.click(await screen.findByRole("button", { name: "List view" }));

  it("lists current and past wishes with their counts", async () => {
    renderMine([
      wish({ title: "Current", reactionCount: 2, commentCount: 1 }),
      wish({ title: "Archived one", status: "archived" }),
    ]);
    await showList();
    const current = screen.getByRole("button", { name: "Current — open details" }).closest("li");
    expect(current).toHaveTextContent("2 reactions·1 comment");
    expect(screen.getByRole("heading", { name: "Past / Fulfilled Wishes" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Archived one — open details" }).closest("li")).toHaveTextContent(
      "Archived",
    );
    expect(screen.getByText("1 wish · growing together")).toBeVisible();
  });

  it("keeps an open wish open when refreshing the list fails", async () => {
    const client = testQueryClient();
    wishesGet.mockResolvedValue(reply({ wishes: [wish({ title: "Hanging" })] }));
    renderWithQuery(<MyWishes currentUserId={ME} />, client);
    fireEvent.click(await screen.findByRole("button", { name: "Hanging" }));
    wishesGet.mockResolvedValue(reply({}, 500));
    await act(async () => {
      await client.invalidateQueries();
      // The cache tells its components in a later task.
      await new Promise((resolve) => setTimeout(resolve));
    });
    expect(screen.getByRole("heading", { name: "Hanging" })).toBeVisible();
  });

  it("opens a wish from the tree", async () => {
    renderMine([wish({ title: "Hanging" })]);
    const tree = await screen.findByRole("group", { name: "Wishing Tree" });
    fireEvent.click(within(tree).getByRole("button", { name: "Hanging" }));
    expect(await screen.findByRole("heading", { name: "Hanging" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Archive" })).toBeVisible();
  });

  it("warns near the limit and replaces the button at it", async () => {
    const { unmount } = renderMine(manyWishes(WISH_ACTIVE_LIMIT - 4));
    expect(await screen.findByText(/Room for 4 more wishes/)).toBeVisible();
    unmount();

    renderMine(manyWishes(WISH_ACTIVE_LIMIT));
    expect(await screen.findByText("Your tree is full for now.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Make a wish/ })).toBeNull();
  });

  it("makes a wish and closes the form", async () => {
    wishesPost.mockResolvedValue(reply({ wish: wish({ id: "new" }) }, 201));
    renderMine([]);
    await screen.findByText("No wishes yet. Make one!");
    fireEvent.click(screen.getByRole("button", { name: /Make a wish/ }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: " Learn to sail " } });
    fireEvent.click(screen.getByRole("button", { name: "Save wish" }));
    await waitFor(() => expect(screen.queryByLabelText("Title")).toBeNull());
    expect(wishesPost).toHaveBeenCalledWith({ json: { title: "Learn to sail", description: null } });
    expect(wishesGet).toHaveBeenCalledTimes(2);
  });

  it("archives a wish from its dialog", async () => {
    const target = wish({ title: "Let go" });
    wishPatch.mockResolvedValue(reply({ wish: { ...target, status: "archived" } }));
    renderMine([target]);
    await showList();
    fireEvent.click(screen.getByRole("button", { name: "Let go — open details" }));
    fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
    await waitFor(() =>
      expect(wishPatch).toHaveBeenCalledWith({ param: { id: target.id }, json: { status: "archived" } }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("edits a wish's title and description", async () => {
    const target = wish({ title: "Old title", description: "Old words" });
    wishPatch.mockResolvedValue(reply({ wish: target }));
    renderMine([target]);
    await showList();
    fireEvent.click(screen.getByRole("button", { name: "Old title — open details" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Wish title" }), { target: { value: "New title" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Wish description" }), { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(wishPatch).toHaveBeenCalledWith({
        param: { id: target.id },
        json: { title: "New title", description: null },
      }),
    );
  });

  it("explains the limit when reopening a past wish is refused", async () => {
    const past = wish({ title: "Someday", status: "fulfilled" });
    wishPatch.mockResolvedValue(reply({ error: "wish_limit_reached" }, 422));
    renderMine([past]);
    fireEvent.click(await screen.findByRole("button", { name: "Someday — open details" }));
    fireEvent.click(await screen.findByRole("button", { name: "Unfulfill" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(`${WISH_ACTIVE_LIMIT}-wish limit`);
    expect(wishPatch).toHaveBeenCalledWith({ param: { id: past.id }, json: { status: "active" } });
  });

  // A past wish stays in its list, so it must not play the fade-out an
  // active wish plays on its way to the past list.
  it("keeps an archived wish visible and openable after fulfilling it", async () => {
    const archived = wish({ title: "Old dream", status: "archived" });
    wishesGet
      .mockResolvedValueOnce(reply({ wishes: [archived] }))
      .mockResolvedValue(reply({ wishes: [{ ...archived, status: "fulfilled" }] }));
    wishPatch.mockResolvedValue(reply({ wish: { ...archived, status: "fulfilled" } }));
    renderWithQuery(<MyWishes currentUserId={ME} />);

    const card = await screen.findByRole("button", { name: "Old dream — open details" });
    fireEvent.click(card);
    fireEvent.click(await screen.findByRole("button", { name: "Fulfill" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(card.closest("li")).toHaveTextContent("Fulfilled ✓"));
    expect(card.closest("li")?.getAttribute("style")).not.toContain("wish-fulfill");

    fireEvent.click(card);
    expect(await screen.findByRole("dialog")).toBeVisible();
  });

  it("won't reopen a wish while its delete is still running", async () => {
    const target = wish({ title: "Slow goodbye" });
    vi.mocked(api.wishes[":id"].$delete).mockReturnValue(new Promise(() => {}));
    renderMine([target]);
    await showList();

    const card = screen.getByRole("button", { name: "Slow goodbye — open details" });
    fireEvent.click(card);
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete anyway" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Deleting…" })).toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(card);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("MemberWishesList", () => {
  const renderMember = (wishes: Wish[], isOwnProfile = false) => {
    memberWishesGet.mockResolvedValue(reply({ wishes }));
    return renderWithQuery(<MemberWishesList profileId={FRIEND} isOwnProfile={isOwnProfile} currentUserId={ME} />);
  };

  it("hangs the wishes past the tree's spots as cards below it", async () => {
    renderMember(manyWishes(12).map((w) => ({ ...w, authorId: FRIEND })));
    await screen.findByRole("group", { name: "Wishing Tree" });
    expect(screen.getByRole("button", { name: "Wish 11 — open details" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Wish 12 — open details" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Wish 1 — open details" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    expect(screen.getAllByRole("button", { name: /— open details$/ })).toHaveLength(12);
  });

  it("opens a wish for reactions and comments", async () => {
    renderMember([wish({ title: "Visit Kyoto", authorId: FRIEND })]);
    fireEvent.click(await screen.findByRole("button", { name: "List view" }));
    fireEvent.click(screen.getByRole("button", { name: "Visit Kyoto — open details" }));
    expect(await screen.findByRole("heading", { name: "Visit Kyoto" })).toBeVisible();
    expect(await screen.findByRole("textbox", { name: "Comment" })).toBeVisible();
  });

  it("points a member with no wishes to /wishes on their own profile", async () => {
    renderMember([], true);
    expect(await screen.findByRole("link", { name: "Make one?" })).toHaveAttribute("href", "/wishes");
    expect(screen.getByRole("link", { name: "Manage" })).toHaveAttribute("href", "/wishes");
  });
});

describe("DiscoverWishes", () => {
  const renderDiscover = (wishes: DiscoverWish[], total = wishes.length) => {
    discoverGet.mockResolvedValue(reply({ wishes, total }));
    return renderWithQuery(<DiscoverWishes currentUserId={ME} />);
  };

  it("shows the community total and links each wish to its author's profile", async () => {
    renderDiscover([discoverWish({ title: "Start a choir" })], 64);
    expect(await screen.findByText("64 active wishes from the community")).toBeVisible();
    expect(screen.getByRole("link", { name: "Fern Friend" })).toHaveAttribute("href", "/members/fern#wishes");
    expect(screen.queryByRole("button", { name: /Surprise me/ })).toBeNull();
  });

  it("offers a spotlight of five once there are more than five wishes", async () => {
    renderDiscover(Array.from({ length: 6 }, (_, i) => discoverWish({ title: `Wish ${i}` })));
    fireEvent.click(await screen.findByRole("button", { name: /Surprise me/ }));
    expect(screen.getByText("✨ Just for you")).toBeVisible();
    expect(screen.getAllByRole("button", { name: /— open details$/ })).toHaveLength(11);
  });

  it("says so when no one else has a wish", async () => {
    renderDiscover([]);
    expect(await screen.findByText("No active wishes from other members yet.")).toBeVisible();
  });
});
