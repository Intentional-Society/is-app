import Link from "next/link";
import { useState } from "react";

import { Field } from "@/components/field";
import { FormStatusLine } from "@/components/form-status-line";
import { HelperText } from "@/components/helper-text";
import { SectionHeading } from "@/components/section-heading";
import { TextLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import { formatMoney, isAmount } from "@/lib/iv/money";
import type { IVEntityDetail, IVEntityRelationDetail, IVEntitySummary, IVViewerContext } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";
import { useFormStatus } from "@/lib/use-form-status";

const isPending = (r: IVEntityRelationDetail) => r.relationType === "proposed_to" && r.status === "pending";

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
  const fromVentures = fund.relations.filter(
    (r) =>
      r.otherEntity.entityType === "venture" && (r.relationType === "proposed_to" || r.relationType === "funded_by"),
  );
  const pending = fromVentures.filter(isPending);
  const decided = fromVentures.filter((r) => !isPending(r));

  return (
    <Card as="section" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <SectionHeading as="h3" variant="card">
            Venture Proposals & Allocations
          </SectionHeading>
          <HelperText size="xs">Ventures seeking funding from {fund.title}, plus approved allocations.</HelperText>
        </div>
        <HelperText as="span" size="xs">
          {pending.length} pending · {decided.filter((r) => r.relationType === "funded_by").length} funded
        </HelperText>
      </div>

      {fromVentures.length === 0 ? (
        <HelperText>No Venture proposals or funding allocations yet.</HelperText>
      ) : (
        <ul className="flex flex-col gap-3">
          {pending.map((proposal) => (
            <PendingProposal key={proposal.id} fund={fund} proposal={proposal} onDecided={onRefresh} />
          ))}
          {decided.map((relation) => (
            <Card as="li" tone="inset" key={relation.id} className="flex flex-wrap items-center justify-between gap-2">
              <ProposalSummary
                relation={relation}
                label={`${relation.relationType === "funded_by" ? "Funded" : "Proposal"} · ${relation.status}`}
              />
              {relation.amount && (
                <span className="text-sm font-semibold text-foreground">
                  {formatMoney(Number(relation.amount), relation.currency)}
                </span>
              )}
            </Card>
          ))}
        </ul>
      )}

      {(viewer.isParticipant || viewer.isIVAdmin) && (
        <div className="border-t border-border pt-4">
          <SectionHeading as="h4" variant="small" className="mb-2">
            Submit a Venture Proposal
          </SectionHeading>
          {ventures.length === 0 ? (
            <HelperText size="xs">
              No Ventures available yet. <TextLink href="/iv/ventures">Browse or create a Venture</TextLink> to propose
              it to this Fund.
            </HelperText>
          ) : (
            <ProposeForm fund={fund} ventures={ventures} onProposed={onRefresh} />
          )}
        </div>
      )}
    </Card>
  );
}

// The venture, where its proposal stands, and what it said.
function ProposalSummary({
  relation: { otherEntity, notes },
  label,
  children,
}: {
  relation: IVEntityRelationDetail;
  label: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/iv/ventures/${otherEntity.slug}`} className="font-semibold text-foreground hover:underline">
          {otherEntity.title}
        </Link>
        <Badge variant="pill" className="capitalize text-muted-foreground">
          {label}
        </Badge>
        {children}
      </div>
      {notes && <HelperText size="xs">{notes}</HelperText>}
    </div>
  );
}

function PendingProposal({
  fund,
  proposal,
  onDecided,
}: {
  fund: IVEntityDetail;
  proposal: IVEntityRelationDetail;
  onDecided: () => Promise<void>;
}) {
  // Starts at what was asked for; the host may approve another amount.
  const [amount, setAmount] = useState(proposal.amount ?? "");
  const { status, submitting, run } = useFormStatus();
  const relation = apiClient.api.iv.entities[":slug"].relations[":relationId"];
  const param = { slug: fund.slug, relationId: proposal.id };

  const approve = async () => {
    if (amount.trim() && !isAmount(amount)) {
      throw new Error("Approved amount must be a valid non-negative number (up to 2 decimal places).");
    }
    const json = { relationType: "funded_by", status: "approved", amount: amount.trim() || null } as const;
    await readJson(await relation.$patch({ param, json }), "Failed to approve proposal");
    await onDecided();
  };
  const reject = async () => {
    await readJson(await relation.$patch({ param, json: { status: "rejected" } }), "Failed to reject proposal");
    await onDecided();
  };

  return (
    <Card as="li" tone="inset" className="flex flex-col gap-3 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <ProposalSummary relation={proposal} label="Pending proposal">
          {proposal.amount && (
            <span className="text-xs font-medium text-foreground">
              Requested: {formatMoney(Number(proposal.amount), proposal.currency)}
            </span>
          )}
        </ProposalSummary>
        {fund.canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              inputMode="decimal"
              aria-label={`Allocation amount for ${proposal.otherEntity.title}`}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={`Amount (${proposal.currency})`}
              className="w-32 text-sm"
            />
            <Button type="button" variant="secondary" size="sm" disabled={submitting} onClick={() => void run(approve)}>
              {submitting ? "Saving…" : "Approve"}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={submitting}
              onClick={() => void run(reject)}
            >
              Reject
            </Button>
          </div>
        )}
      </div>
      <FormStatusLine status={status} />
    </Card>
  );
}

function ProposeForm({
  fund,
  ventures,
  onProposed,
}: {
  fund: IVEntityDetail;
  ventures: IVEntitySummary[];
  onProposed: () => Promise<void>;
}) {
  const [ventureSlug, setVentureSlug] = useState(ventures[0].slug);
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const { status, submitting, run } = useFormStatus();

  const propose = async () => {
    if (amount.trim() && !isAmount(amount)) {
      throw new Error("Amount must be a valid non-negative number (up to 2 decimal places).");
    }
    const res = await apiClient.api.iv.entities[":slug"].relations.$post({
      param: { slug: ventureSlug },
      json: {
        targetEntityId: fund.id,
        relationType: "proposed_to",
        amount: amount.trim() || null,
        notes: notes.trim() || null,
      },
    });
    await readJson(res, "Failed to submit proposal", {
      forbidden: "You can only submit proposals from Ventures you host or steward.",
    });
    setAmount("");
    setNotes("");
    await onProposed();
  };

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run(propose);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Venture" htmlFor="proposal-venture-select">
          <Select id="proposal-venture-select" value={ventureSlug} onValueChange={setVentureSlug} className="w-full">
            {ventures.map((v) => (
              <option key={v.id} value={v.slug}>
                {v.title} ({v.stage})
              </option>
            ))}
          </Select>
        </Field>
        <Field label={`Requested Amount (${fund.metadata.currency ?? "USD"})`} htmlFor="proposal-amount">
          <Input
            id="proposal-amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="e.g., 5000"
          />
        </Field>
      </div>
      <Field label="Proposal Notes (optional)" htmlFor="proposal-notes">
        <Textarea
          id="proposal-notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Briefly describe how this Venture aligns with the Fund's thesis and how the allocation will be used."
        />
      </Field>
      <div className="flex items-center justify-end gap-3">
        <FormStatusLine status={status} success="Proposal submitted to this Fund." />
        <Button type="submit" variant="secondary" size="sm" disabled={submitting}>
          {submitting ? "Submitting…" : "Submit Proposal"}
        </Button>
      </div>
    </form>
  );
}
