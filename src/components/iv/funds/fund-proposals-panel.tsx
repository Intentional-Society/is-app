"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { IVEntityDetail, IVEntitySummary, IVViewerContext } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";

const AMOUNT_REGEX = /^\d+(\.\d{1,2})?$/;

export function FundProposalsPanel({
  fund,
  ventures,
  viewer,
  onRefresh,
}: {
  fund: IVEntityDetail;
  ventures: IVEntitySummary[];
  viewer: Pick<IVViewerContext, "isParticipant" | "isIVAdmin">;
  onRefresh: () => Promise<void>;
}) {
  const [selectedVentureSlug, setSelectedVentureSlug] = useState(ventures[0]?.slug ?? "");
  const [proposalAmount, setProposalAmount] = useState("");
  const [proposalNotes, setProposalNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const [draftAmounts, setDraftAmounts] = useState<Record<string, string>>({});
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const currency = fund.financials?.currency ?? fund.metadata.currency ?? "USD";
  const ventureRelations = fund.relations.filter(
    (rel) =>
      rel.otherEntity.entityType === "venture" &&
      (rel.relationType === "proposed_to" || rel.relationType === "funded_by"),
  );
  const pendingProposals = ventureRelations.filter((r) => r.relationType === "proposed_to" && r.status === "pending");
  const decidedRelations = ventureRelations.filter(
    (r) => !(r.relationType === "proposed_to" && r.status === "pending"),
  );

  const canPropose = viewer.isParticipant || viewer.isIVAdmin;

  const handleSubmitProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVentureSlug) {
      setSubmitError("Select a Venture to submit a proposal from.");
      return;
    }

    const trimmedAmount = proposalAmount.trim();
    if (trimmedAmount && !AMOUNT_REGEX.test(trimmedAmount)) {
      setSubmitError("Amount must be a valid non-negative number (up to 2 decimal places).");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);
    try {
      await readJson(
        await apiClient.api.iv.entities[":slug"].relations.$post({
          param: { slug: selectedVentureSlug },
          json: {
            targetEntityId: fund.id,
            relationType: "proposed_to",
            amount: trimmedAmount || null,
            notes: proposalNotes.trim() || null,
          },
        }),
        "Failed to submit proposal",
        {
          forbidden: "You can only submit proposals from Ventures you host or steward.",
        },
      );
      setProposalAmount("");
      setProposalNotes("");
      setSubmitSuccess("Proposal submitted to this Fund.");
      await onRefresh();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not submit proposal");
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async (relationId: string, fallbackAmount: string | null) => {
    const rawAmount = (draftAmounts[relationId] ?? fallbackAmount ?? "").trim();
    if (rawAmount && !AMOUNT_REGEX.test(rawAmount)) {
      setActionError("Approved amount must be a valid non-negative number (up to 2 decimal places).");
      return;
    }

    setActionBusyId(relationId);
    setActionError(null);
    try {
      await readJson(
        await apiClient.api.iv.entities[":slug"].relations[":relationId"].$patch({
          param: { slug: fund.slug, relationId },
          json: {
            relationType: "funded_by",
            status: "approved",
            amount: rawAmount || null,
          },
        }),
        "Failed to approve proposal",
      );
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not approve proposal");
    } finally {
      setActionBusyId(null);
    }
  };

  const handleReject = async (relationId: string) => {
    setActionBusyId(relationId);
    setActionError(null);
    try {
      await readJson(
        await apiClient.api.iv.entities[":slug"].relations[":relationId"].$patch({
          param: { slug: fund.slug, relationId },
          json: { status: "rejected" },
        }),
        "Failed to reject proposal",
      );
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not reject proposal");
    } finally {
      setActionBusyId(null);
    }
  };

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-card-foreground">Venture Proposals & Allocations</h3>
          <p className="text-xs text-muted-foreground">
            Ventures seeking funding from {fund.title}, plus approved allocations.
          </p>
        </div>
        <span className="text-xs text-muted-foreground">
          {pendingProposals.length} pending · {decidedRelations.filter((r) => r.relationType === "funded_by").length}{" "}
          funded
        </span>
      </div>

      {actionError ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {actionError}
        </p>
      ) : null}

      {pendingProposals.length === 0 && decidedRelations.length === 0 ? (
        <p className="text-sm text-muted-foreground">No Venture proposals or funding allocations yet.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {pendingProposals.map((rel) => {
            const draftAmount = draftAmounts[rel.id] ?? rel.amount ?? "";
            const busy = actionBusyId === rel.id;
            return (
              <div
                key={rel.id}
                className="flex flex-col gap-3 rounded-lg border border-border bg-background p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/iv/ventures/${rel.otherEntity.slug}`}
                      className="font-semibold text-foreground hover:underline"
                    >
                      {rel.otherEntity.title}
                    </Link>
                    <span className="rounded-full border border-border px-2 py-0.5 text-xs capitalize text-muted-foreground">
                      Pending proposal
                    </span>
                    {rel.amount ? (
                      <span className="text-xs font-medium text-foreground">
                        Requested: {currency} {Number(rel.amount).toLocaleString()}
                      </span>
                    ) : null}
                  </div>
                  {rel.notes ? <p className="text-xs text-muted-foreground">{rel.notes}</p> : null}
                </div>

                {fund.canEdit ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      type="text"
                      inputMode="decimal"
                      aria-label={`Allocation amount for ${rel.otherEntity.title}`}
                      value={draftAmount}
                      onChange={(e) => setDraftAmounts((prev) => ({ ...prev, [rel.id]: e.target.value }))}
                      placeholder={`Amount (${currency})`}
                      className="w-32 text-sm"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleApprove(rel.id, rel.amount)}
                    >
                      {busy ? "Saving…" : "Approve"}
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleReject(rel.id)}
                    >
                      Reject
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })}

          {decidedRelations.map((rel) => (
            <div
              key={rel.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background p-3"
            >
              <div className="flex flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/iv/ventures/${rel.otherEntity.slug}`}
                    className="font-medium text-foreground hover:underline"
                  >
                    {rel.otherEntity.title}
                  </Link>
                  <span className="rounded-full border border-border px-2 py-0.5 text-xs capitalize text-muted-foreground">
                    {rel.relationType === "funded_by" ? `Funded · ${rel.status}` : `Proposal · ${rel.status}`}
                  </span>
                </div>
                {rel.notes ? <p className="text-xs text-muted-foreground">{rel.notes}</p> : null}
              </div>

              {rel.amount ? (
                <span className="text-sm font-semibold text-foreground">
                  {currency} {Number(rel.amount).toLocaleString()}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {canPropose ? (
        <div className="border-t border-border pt-4">
          <h4 className="mb-2 text-sm font-semibold text-foreground">Submit a Venture Proposal</h4>
          {ventures.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No Ventures available yet.{" "}
              <Link href="/iv/ventures" className="underline hover:text-foreground">
                Browse or create a Venture
              </Link>{" "}
              to propose it to this Fund.
            </p>
          ) : (
            <form className="flex flex-col gap-3" onSubmit={(e) => void handleSubmitProposal(e)}>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="proposal-venture-select">Venture</Label>
                  <select
                    id="proposal-venture-select"
                    value={selectedVentureSlug}
                    onChange={(e) => setSelectedVentureSlug(e.target.value)}
                    className="h-8 w-full rounded-lg border border-input bg-background px-2.5 py-1 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                  >
                    {ventures.map((v) => (
                      <option key={v.id} value={v.slug}>
                        {v.title} ({v.stage})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="proposal-amount">Requested Amount ({currency})</Label>
                  <Input
                    id="proposal-amount"
                    type="text"
                    inputMode="decimal"
                    value={proposalAmount}
                    onChange={(e) => setProposalAmount(e.target.value)}
                    placeholder="e.g., 5000"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="proposal-notes">Proposal Notes (optional)</Label>
                <Textarea
                  id="proposal-notes"
                  rows={2}
                  value={proposalNotes}
                  onChange={(e) => setProposalNotes(e.target.value)}
                  placeholder="Briefly describe how this Venture aligns with the Fund's thesis and how the allocation will be used."
                />
              </div>

              {submitError ? <p className="text-xs text-destructive">{submitError}</p> : null}
              {submitSuccess ? <p className="text-xs text-primary">{submitSuccess}</p> : null}

              <div className="flex justify-end">
                <Button type="submit" variant="secondary" size="sm" disabled={submitting}>
                  {submitting ? "Submitting…" : "Submit Proposal"}
                </Button>
              </div>
            </form>
          )}
        </div>
      ) : null}
    </section>
  );
}
