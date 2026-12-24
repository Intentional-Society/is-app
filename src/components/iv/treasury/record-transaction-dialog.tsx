"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";

import { ivTreasuryKey } from "@/app/iv/query-keys";
import { ErrorText } from "@/components/error-text";
import { MemberTypeahead } from "@/components/member-typeahead";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { MemberSummary } from "@/lib/api-types";
import { IV_TRANSACTION_TYPES, type IVEntitySummary, type IVTransactionType } from "@/lib/iv/types";
import { readJson } from "@/lib/read-json";

const TRANSACTION_TYPE_LABELS: Record<IVTransactionType, string> = {
  inflow_donation: "Inflow / Donation",
  conceptual_allocation: "Conceptual Allocation",
  disbursement: "Disbursement",
  return_unspent: "Return Unspent",
  physical_transfer: "Physical Transfer",
};

const DEFAULT_PHYSICAL_BY_TYPE: Record<IVTransactionType, boolean> = {
  inflow_donation: true,
  conceptual_allocation: false,
  disbursement: true,
  return_unspent: true,
  physical_transfer: true,
};

const AMOUNT_RE = /^\d+(\.\d{1,2})?$/;

// The member's own date as YYYY-MM-DD, which is how Canada writes it. toISOString
// would give UTC's.
const today = () => new Date().toLocaleDateString("en-CA");

export function RecordTransactionDialog({
  entities,
  onSuccess,
}: {
  entities: IVEntitySummary[];
  onSuccess?: () => void;
}) {
  const queryClient = useQueryClient();
  const formId = useId();
  const [open, setOpen] = useState(false);

  const [transactionType, setTransactionType] = useState<IVTransactionType>("inflow_donation");
  const [isPhysicalMovement, setIsPhysicalMovement] = useState(true);
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [custodialAccountLabel, setCustodialAccountLabel] = useState("");
  const [steward, setSteward] = useState<MemberSummary | null>(null);
  const [sourceEntityId, setSourceEntityId] = useState("");
  const [targetEntityId, setTargetEntityId] = useState("");
  const [occurredAt, setOccurredAt] = useState(today);
  const [notes, setNotes] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const funds = entities.filter((e) => e.entityType === "fund");
  const ventures = entities.filter((e) => e.entityType !== "fund");

  const resetForm = () => {
    setTransactionType("inflow_donation");
    setIsPhysicalMovement(true);
    setAmount("");
    setCurrency("USD");
    setCustodialAccountLabel("");
    setSteward(null);
    setSourceEntityId("");
    setTargetEntityId("");
    setOccurredAt(today());
    setNotes("");
    setValidationError(null);
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const trimmedAmount = amount.trim();
      const trimmedCurrency = currency.trim().toUpperCase();
      return readJson(
        await apiClient.api.iv.treasury.transactions.$post({
          json: {
            transactionType,
            isPhysicalMovement,
            amount: trimmedAmount,
            currency: trimmedCurrency,
            custodialAccountLabel: custodialAccountLabel.trim() || null,
            stewardId: steward?.id ?? null,
            sourceEntityId: sourceEntityId || null,
            targetEntityId: targetEntityId || null,
            notes: notes.trim() || null,
            occurredAt: occurredAt ? new Date(`${occurredAt}T12:00:00Z`).toISOString() : null,
          },
        }),
        "Could not record transaction",
      );
    },
    onSuccess: () => {
      setOpen(false);
      resetForm();
      void queryClient.invalidateQueries({ queryKey: ivTreasuryKey() });
      onSuccess?.();
    },
  });

  const handleTypeChange = (nextType: IVTransactionType) => {
    setTransactionType(nextType);
    setIsPhysicalMovement(DEFAULT_PHYSICAL_BY_TYPE[nextType]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedAmount = amount.trim();
    if (!AMOUNT_RE.test(trimmedAmount) || Number(trimmedAmount) <= 0) {
      setValidationError("Enter a positive amount with up to 2 decimal places (e.g. 2500.00).");
      return;
    }
    if (!/^[A-Za-z]{3,10}$/.test(currency.trim())) {
      setValidationError("Currency must be a 3–10 letter code such as USD.");
      return;
    }
    setValidationError(null);
    mutation.mutate();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setValidationError(null);
      }}
    >
      <DialogTrigger render={<Button variant="secondary" />}>Record Ledger Entry</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record Treasury Ledger Entry</DialogTitle>
          <DialogDescription>
            Log a physical custody movement or a conceptual fund earmark. Only IV Admins and Fund hosts can post
            entries.
          </DialogDescription>
        </DialogHeader>

        <form id={formId} onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${formId}-type`}>Transaction Type</Label>
              <select
                id={`${formId}-type`}
                value={transactionType}
                onChange={(e) => handleTypeChange(e.target.value as IVTransactionType)}
                className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                {IV_TRANSACTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TRANSACTION_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${formId}-date`}>Date</Label>
              <Input
                id={`${formId}-date`}
                type="date"
                value={occurredAt}
                onChange={(e) => setOccurredAt(e.target.value)}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
            <input
              type="checkbox"
              checked={isPhysicalMovement}
              onChange={(e) => setIsPhysicalMovement(e.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            <span>Physical custody movement (bank or fiscal sponsor cash)</span>
          </label>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor={`${formId}-amount`}>Amount</Label>
              <Input
                id={`${formId}-amount`}
                inputMode="decimal"
                placeholder="2500.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${formId}-currency`}>Currency</Label>
              <Input
                id={`${formId}-currency`}
                placeholder="USD"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                maxLength={10}
                required
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${formId}-custody`}>Custodial Account Label (optional)</Label>
            <Input
              id={`${formId}-custody`}
              placeholder="e.g. Fiscal Sponsor Pool, Mercury Checking"
              value={custodialAccountLabel}
              onChange={(e) => setCustodialAccountLabel(e.target.value)}
              maxLength={120}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${formId}-source`}>Source Space</Label>
              <select
                id={`${formId}-source`}
                value={sourceEntityId}
                onChange={(e) => setSourceEntityId(e.target.value)}
                className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                <option value="">Treasury / External</option>
                {funds.length > 0 ? (
                  <optgroup label="Funds">
                    {funds.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.title}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                {ventures.length > 0 ? (
                  <optgroup label="Ventures & Orgs">
                    {ventures.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.title}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${formId}-target`}>Target Space</Label>
              <select
                id={`${formId}-target`}
                value={targetEntityId}
                onChange={(e) => setTargetEntityId(e.target.value)}
                className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                <option value="">General Treasury Pool</option>
                {funds.length > 0 ? (
                  <optgroup label="Funds">
                    {funds.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.title}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                {ventures.length > 0 ? (
                  <optgroup label="Ventures & Orgs">
                    {ventures.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.title}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <MemberTypeahead
              label="Steward (optional)"
              triggerLabel="Select steward…"
              selectedLabel={steward?.displayName ?? null}
              selectedIds={steward ? [steward.id] : []}
              onSelect={(m) => setSteward(m)}
            />
            {steward ? (
              <button
                type="button"
                onClick={() => setSteward(null)}
                className="self-start text-xs text-muted-foreground underline hover:text-foreground"
              >
                Clear steward
              </button>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${formId}-notes`}>Notes (optional)</Label>
            <Textarea
              id={`${formId}-notes`}
              placeholder="Context, grant memo, or invoice reference…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
            />
          </div>

          <ErrorText>{validationError ?? (mutation.error ? mutation.error.message : null)}</ErrorText>
        </form>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="secondary" disabled={mutation.isPending}>
            {mutation.isPending ? "Saving…" : "Save Entry"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
