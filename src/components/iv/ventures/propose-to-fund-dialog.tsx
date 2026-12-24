import { Send } from "lucide-react";
import { useState } from "react";

import { Field } from "@/components/field";
import { FormStatusLine } from "@/components/form-status-line";
import type { Space } from "@/components/iv/use-space";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import { isAmount } from "@/lib/iv/money";
import type { IVEntityStage } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";
import { useFormStatus } from "@/lib/use-form-status";

export type FundOption = { id: string; title: string; stage: IVEntityStage; currency: string };

export function ProposeToFundDialog({ space: { entity, refresh }, funds }: { space: Space; funds: FundOption[] }) {
  const [open, setOpen] = useState(false);
  const [fundId, setFundId] = useState(funds[0]?.id ?? "");
  // The fund's page reads the amount in its own currency.
  const currency = funds.find((fund) => fund.id === fundId)?.currency ?? "USD";
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const { status, submitting, run } = useFormStatus();

  const submit = async () => {
    const sent = await run(async () => {
      if (amount.trim() && !isAmount(amount)) {
        throw new Error("Requested amount must be a valid positive number (e.g. 15000).");
      }
      const res = await apiClient.api.iv.entities[":slug"].relations.$post({
        param: { slug: entity.slug },
        json: {
          targetEntityId: fundId,
          relationType: "proposed_to",
          amount: amount.trim() || null,
          notes: notes.trim() || null,
        },
      });
      await readJson(res, "Couldn't submit the proposal.");
      await refresh();
    });
    if (!sent) return;
    setOpen(false);
    setAmount("");
    setNotes("");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="primary" size="sm" disabled={funds.length === 0} />}>
        <Send className="h-3.5 w-3.5" />
        Propose to Fund
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Propose Venture to a Fund</DialogTitle>
          <DialogDescription>Submit a funding proposal relation from {entity.title} to an IV Fund.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 py-1">
          <Field label="Target Fund" htmlFor="propose-fund-select">
            <Select id="propose-fund-select" value={fundId} onValueChange={setFundId} className="w-full">
              {funds.map((fund) => (
                <option key={fund.id} value={fund.id}>
                  {fund.title} ({fund.stage})
                </option>
              ))}
            </Select>
          </Field>
          <Field label={`Requested Amount (${currency}, optional)`} htmlFor="propose-amount">
            <Input
              id="propose-amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 15000"
            />
          </Field>
          <Field label="Proposal Notes (optional)" htmlFor="propose-notes">
            <Textarea
              id="propose-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Brief summary of requested support and milestones…"
            />
          </Field>
        </div>

        <FormStatusLine status={status} />

        <DialogFooter>
          <DialogClose render={<Button type="button" variant="primary" disabled={submitting} />}>Cancel</DialogClose>
          <Button type="button" variant="secondary" disabled={submitting} onClick={() => void submit()}>
            {submitting ? "Submitting…" : "Submit Proposal"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
