"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Avatar } from "@/components/avatar";
import { LocalTime } from "@/components/local-time";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { IVCommentItem, IVCommentTargetType } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";

export function CommentsThread({
  targetType,
  targetId,
  heading = "Discussion",
}: {
  targetType: IVCommentTargetType;
  targetId: string;
  heading?: string;
}) {
  const queryClient = useQueryClient();
  const queryKey = ["iv", "comments", targetType, targetId] as const;
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");

  const { data, isPending, isError } = useQuery({
    queryKey,
    queryFn: async () =>
      readJson(
        await apiClient.api.iv.comments.$get({
          query: { targetType, targetId },
        }),
        "iv/comments",
      ),
  });

  const postMutation = useMutation({
    mutationFn: async (input: { body: string; parentCommentId?: string | null }) =>
      readJson(
        await apiClient.api.iv.comments.$post({
          json: {
            targetType,
            targetId,
            parentCommentId: input.parentCommentId ?? null,
            body: input.body,
          },
        }),
        "iv/comments",
      ),
    onSuccess: () => {
      setBody("");
      setReplyBody("");
      setReplyTo(null);
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) =>
      readJson(await apiClient.api.iv.comments[":id"].$delete({ param: { id } }), "iv/comments"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const comments: IVCommentItem[] = data?.comments ?? [];
  const canComment = data?.canComment ?? false;

  const topLevel = comments.filter((c) => !c.parentCommentId);
  const repliesByParent = new Map<string, IVCommentItem[]>();
  for (const c of comments) {
    if (!c.parentCommentId) continue;
    const list = repliesByParent.get(c.parentCommentId) ?? [];
    list.push(c);
    repliesByParent.set(c.parentCommentId, list);
  }

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-card-foreground">{heading}</h3>
        <span className="text-xs text-muted-foreground">{comments.length} comments</span>
      </div>

      {isPending ? (
        <p className="text-sm text-muted-foreground">Loading discussion…</p>
      ) : isError ? (
        <p className="text-sm text-destructive">Could not load comments.</p>
      ) : topLevel.length === 0 ? (
        <p className="text-sm text-muted-foreground">No comments yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {topLevel.map((comment) => {
            const replies = repliesByParent.get(comment.id) ?? [];
            return (
              <li key={comment.id} className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Avatar
                      name={comment.author.displayName}
                      url={comment.author.avatarUrl}
                      className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-[10px] font-semibold text-muted-foreground"
                    />
                    <Link
                      href={`/members/${comment.author.slug ?? comment.author.id}`}
                      className="text-xs font-semibold hover:underline"
                    >
                      {comment.author.displayName ?? "IS Member"}
                    </Link>
                    <span className="text-xs text-muted-foreground">
                      <LocalTime iso={comment.createdAt} withTime />
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {canComment ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          setReplyTo(replyTo === comment.id ? null : comment.id);
                          setReplyBody("");
                        }}
                      >
                        Reply
                      </Button>
                    ) : null}
                    {comment.canDelete ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={deleteMutation.isPending}
                        onClick={() => deleteMutation.mutate(comment.id)}
                      >
                        Delete
                      </Button>
                    ) : null}
                  </div>
                </div>

                <p className="whitespace-pre-wrap text-sm text-foreground">{comment.body}</p>

                {replies.length > 0 ? (
                  <ul className="mt-1 flex flex-col gap-2 border-l-2 border-border pl-3">
                    {replies.map((reply) => (
                      <li key={reply.id} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold">{reply.author.displayName ?? "IS Member"}</span>
                            <span className="text-xs text-muted-foreground">
                              <LocalTime iso={reply.createdAt} withTime />
                            </span>
                          </div>
                          {reply.canDelete ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              disabled={deleteMutation.isPending}
                              onClick={() => deleteMutation.mutate(reply.id)}
                            >
                              Delete
                            </Button>
                          ) : null}
                        </div>
                        <p className="whitespace-pre-wrap text-sm text-foreground">{reply.body}</p>
                      </li>
                    ))}
                  </ul>
                ) : null}

                {replyTo === comment.id ? (
                  <form
                    className="mt-2 flex flex-col gap-2 border-t border-border pt-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!replyBody.trim()) return;
                      postMutation.mutate({ body: replyBody, parentCommentId: comment.id });
                    }}
                  >
                    <Textarea
                      rows={2}
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder="Write a reply…"
                    />
                    <div className="flex gap-2">
                      <Button type="submit" variant="secondary" size="sm" disabled={postMutation.isPending}>
                        Post Reply
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setReplyTo(null)}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {canComment ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!body.trim()) return;
            postMutation.mutate({ body });
          }}
        >
          <Textarea
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Share a question, feedback, or update…"
          />
          {postMutation.isError ? (
            <p className="text-xs text-destructive">Failed to post comment. Please try again.</p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" variant="secondary" size="sm" disabled={postMutation.isPending || !body.trim()}>
              {postMutation.isPending ? "Posting…" : "Post Comment"}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
