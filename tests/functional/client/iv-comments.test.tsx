import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => {
  const comments = { $get: vi.fn(), $post: vi.fn(), ":id": { $delete: vi.fn() } };
  return { apiClient: { api: { iv: { comments } } } };
});

import { CommentsThread } from "@/components/iv/comments-thread";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply } from "./helpers";

const $get = vi.mocked(apiClient.api.iv.comments.$get);
const $post = vi.mocked(apiClient.api.iv.comments.$post);
const $delete = vi.mocked(apiClient.api.iv.comments[":id"].$delete);

const ADA = { id: "ada", slug: "ada", displayName: "Ada", avatarUrl: null };
const comment = { id: "c1", parentCommentId: null, body: "First!", createdAt: "2026-01-01T00:00:00Z", author: ADA };
const draft = () => screen.getByPlaceholderText(/Share a question/);

beforeEach(async () => {
  vi.resetAllMocks();
  $get.mockResolvedValue(
    reply({
      canComment: true,
      comments: [
        { ...comment, canDelete: true },
        { ...comment, id: "c2", parentCommentId: "c1", body: "Second!", canDelete: false },
      ],
    }),
  );
  $post.mockResolvedValue(reply({ comment }, 201));
  renderWithQuery(<CommentsThread targetType="entity" targetId="e1" />);
  await screen.findByText("First!");
});

it("posts a comment and empties the box", async () => {
  fireEvent.change(draft(), { target: { value: "Hello" } });
  fireEvent.click(screen.getByRole("button", { name: "Post Comment" }));
  await waitFor(() => expect(draft()).toHaveValue(""));
  expect($post).toHaveBeenCalledWith({
    json: { targetType: "entity", targetId: "e1", parentCommentId: null, body: "Hello" },
  });
});

it("keeps a half-written comment when a reply is posted", async () => {
  fireEvent.change(draft(), { target: { value: "Still thinking" } });
  fireEvent.click(screen.getByRole("button", { name: "Reply" }));
  fireEvent.change(screen.getByPlaceholderText("Write a reply…"), { target: { value: "Agreed" } });
  fireEvent.click(screen.getByRole("button", { name: "Post Reply" }));
  await waitFor(() => expect(screen.queryByPlaceholderText("Write a reply…")).toBeNull());
  expect($post).toHaveBeenCalledWith({ json: expect.objectContaining({ parentCommentId: "c1", body: "Agreed" }) });
  expect(draft()).toHaveValue("Still thinking");
});

it("keeps a half-written reply when refreshing the comments fails", async () => {
  fireEvent.click(screen.getByRole("button", { name: "Reply" }));
  fireEvent.change(screen.getByPlaceholderText("Write a reply…"), { target: { value: "Agreed" } });
  // Posting a comment refreshes the list.
  $get.mockResolvedValue(reply({}, 500));
  fireEvent.change(draft(), { target: { value: "Hello" } });
  fireEvent.click(screen.getByRole("button", { name: "Post Comment" }));
  await waitFor(() => expect($get).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(draft()).toHaveValue(""));
  await act(() => new Promise((resolve) => setTimeout(resolve)));
  expect(screen.getByPlaceholderText("Write a reply…")).toHaveValue("Agreed");
});

it("shows a reply whose parent is hidden from the viewer", async () => {
  cleanup();
  $get.mockResolvedValue(
    reply({ canComment: true, comments: [{ ...comment, parentCommentId: "gone", body: "Orphan", canDelete: false }] }),
  );
  renderWithQuery(<CommentsThread targetType="entity" targetId="e1" />);
  expect(await screen.findByText("Orphan")).toBeInTheDocument();
  // A reply to a reply would show for no one who sees the parent.
  expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
});

describe("deleting a comment", () => {
  const remove = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("asks first, saying that its replies go too", async () => {
    $delete.mockResolvedValue(reply({ ok: true }));
    remove("Delete");
    expect($delete).not.toHaveBeenCalled();
    remove("Delete with its replies");
    await waitFor(() => expect($delete).toHaveBeenCalledExactlyOnceWith({ param: { id: "c1" } }));
  });

  it("says when it failed", async () => {
    $delete.mockResolvedValue(reply("Internal Server Error", 500));
    remove("Delete");
    remove("Delete with its replies");
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't delete the comment.");
  });
});
