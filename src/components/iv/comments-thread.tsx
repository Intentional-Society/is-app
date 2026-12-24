"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Avatar } from "@/components/avatar";
import { ConfirmButton } from "@/components/confirm-button";
import { ErrorText } from "@/components/error-text";
import { HelperText } from "@/components/helper-text";
import { LocalTime } from "@/components/local-time";
import { SectionHeading } from "@/components/section-heading";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { IVCommentItem, IVCommentTargetType } from "@/lib/iv/types";
import { memberHref } from "@/lib/member-href";
import { plural } from "@/lib/plural";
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
    onSuccess: (_data, { parentCommentId }) => {
      if (parentCommentId) {
        setReplyBody("");
        setReplyTo(null);
      } else {
        setBody("");
      }
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) =>
      readJson(await apiClient.api.iv.comments[":id"].$delete({ param: { id } }), "Couldn't delete the comment."),
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  });

  const comments: IVCommentItem[] = data?.comments ?? [];
  const canComment = data?.canComment ?? false;

  // A reply whose parent the viewer can't see stands on its own, and takes no
  // replies: threads are two levels deep.
  const visibleIds = new Set(comments.map((c) => c.id));
  const parentOf = (c: IVCommentItem) =>
    c.parentCommentId && visibleIds.has(c.parentCommentId) ? c.parentCommentId : null;
  const repliesByParent = Map.groupBy(comments, parentOf);
  const topLevel = repliesByParent.get(null) ?? [];

  return (
    <Card as="section" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <SectionHeading as="h3" variant="card">
          {heading}
        </SectionHeading>
        <HelperText as="span" size="xs">
          {plural(comments.length, "comment")}
        </HelperText>
      </div>

      <ErrorText>{deleteMutation.error?.message}</ErrorText>
      {isPending ? (
        <HelperText>Loading discussion…</HelperText>
      ) : isError && !data ? (
        <ErrorText>Could not load comments.</ErrorText>
      ) : topLevel.length === 0 ? (
        <HelperText>No comments yet.</HelperText>
      ) : (
        <ul className="flex flex-col gap-3">
          {topLevel.map((comment) => {
            const replies = repliesByParent.get(comment.id) ?? [];
            return (
              <Card as="li" tone="inset" key={comment.id} className="flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Avatar name={comment.author.displayName} url={comment.author.avatarUrl} size="6" />
                    <Link href={memberHref(comment.author)} className="text-xs font-semibold hover:underline">
                      {comment.author.displayName ?? "IS Member"}
                    </Link>
                    <HelperText as="span" size="xs">
                      <LocalTime iso={comment.createdAt} withTime />
                    </HelperText>
                  </div>
                  <div className="flex items-center gap-2">
                    {canComment && !comment.parentCommentId ? (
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
                      <ConfirmButton
                        label="Delete"
                        confirmLabel={replies.length > 0 ? "Delete with its replies" : "Confirm delete"}
                        pendingLabel="Deleting…"
                        pending={deleteMutation.isPending}
                        onConfirm={() => deleteMutation.mutateAsync(comment.id)}
                        size="xs"
                        triggerVariant="ghost"
                        cancelVariant="ghost"
                      />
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
                            <HelperText as="span" size="xs">
                              <LocalTime iso={reply.createdAt} withTime />
                            </HelperText>
                          </div>
                          {reply.canDelete ? (
                            <ConfirmButton
                              label="Delete"
                              confirmLabel="Confirm delete"
                              pendingLabel="Deleting…"
                              pending={deleteMutation.isPending}
                              onConfirm={() => deleteMutation.mutateAsync(reply.id)}
                              size="xs"
                              triggerVariant="ghost"
                              cancelVariant="ghost"
                            />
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
              </Card>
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
            <ErrorText className="text-xs">Failed to post comment. Please try again.</ErrorText>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" variant="secondary" size="sm" disabled={postMutation.isPending || !body.trim()}>
              {postMutation.isPending ? "Posting…" : "Post Comment"}
            </Button>
          </div>
        </form>
      ) : null}
    </Card>
  );
}
