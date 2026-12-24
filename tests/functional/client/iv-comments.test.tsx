import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => {
  const comments = { $get: vi.fn(), $post: vi.fn(), ":id": { $delete: vi.fn() } };
  return { apiClient: { api: { iv: { comments } } } };
});

import { CommentsThread } from "@/components/iv/comments-thread";
import { apiClient } from "@/lib/api";

import { renderWithQuery, reply } from "./helpers";

const $get = vi.mocked(apiClient.api.iv.comments.$get);
const $post = vi.mocked(apiClient.api.iv.comments.$post);

const ADA = { id: "ada", slug: "ada", displayName: "Ada", avatarUrl: null };
const comment = { id: "c1", parentCommentId: null, body: "First!", createdAt: "2026-01-01T00:00:00Z", author: ADA };
const draft = () => screen.getByPlaceholderText(/Share a question/);

beforeEach(async () => {
  vi.resetAllMocks();
  $get.mockResolvedValue(reply({ canComment: true, comments: [{ ...comment, canDelete: false }] }));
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
