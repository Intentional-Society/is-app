import type { IVWidgetProps } from "@/lib/iv/widgets";

const formatAmount = (value: number, currency = "USD") => {
  const normalized = currency.trim().toUpperCase() || "USD";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: normalized, maximumFractionDigits: 0 }).format(
      value,
    );
  } catch {
    return `${normalized} ${Math.round(value).toLocaleString("en-US")}`;
  }
};

export function FinancialSummaryWidget({
  widget,
  context,
  isEditing,
  onUpdateConfig,
}: IVWidgetProps<"financial_summary">) {
  const fin = context.entity?.financials;
  const meta = context.entity?.metadata ?? {};

  const currency = (fin?.currency ?? meta.currency ?? "USD").toUpperCase();
  const committed = fin ? fin.committed : Number(meta.totalCommitted ?? 0);
  const allocated = fin ? fin.allocated : Number(meta.totalAllocated ?? 0);
  const disbursed = fin ? fin.disbursed : Number(meta.totalDisbursed ?? 0);
  const remaining = fin ? fin.remaining : Math.max(0, committed - allocated);
  const targetAmount = fin?.targetAmount ?? (typeof meta.totalCommitted === "number" ? meta.totalCommitted : null);

  const allocatedPct = committed > 0 ? Math.min(100, Math.round((allocated / committed) * 100)) : 0;
  const disbursedPct = committed > 0 ? Math.min(100, Math.round((disbursed / committed) * 100)) : 0;
  const showBreakdownBars = widget.config.showBreakdownBars ?? true;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-0.5 font-medium text-foreground">
          Currency: {currency}
        </span>
        <div className="flex flex-wrap items-center gap-3">
          {targetAmount !== null && targetAmount !== committed ? (
            <span>Target: {formatAmount(targetAmount, currency)}</span>
          ) : null}
          {isEditing && onUpdateConfig ? (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-foreground">
              <input
                type="checkbox"
                checked={showBreakdownBars}
                onChange={(e) => void onUpdateConfig({ ...widget.config, showBreakdownBars: e.target.checked })}
              />
              Show progress bars
            </label>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-border bg-background p-3">
          <p className="text-xs text-muted-foreground">Committed</p>
          <p className="text-lg font-semibold">{formatAmount(committed, currency)}</p>
        </div>
        <div className="rounded-lg border border-border bg-background p-3">
          <p className="text-xs text-muted-foreground">Allocated</p>
          <p className="text-lg font-semibold">{formatAmount(allocated, currency)}</p>
        </div>
        <div className="rounded-lg border border-border bg-background p-3">
          <p className="text-xs text-muted-foreground">Disbursed</p>
          <p className="text-lg font-semibold">{formatAmount(disbursed, currency)}</p>
        </div>
        <div className="rounded-lg border border-border bg-background p-3">
          <p className="text-xs text-muted-foreground">Remaining</p>
          <p className="text-lg font-semibold">{formatAmount(remaining, currency)}</p>
        </div>
      </div>

      {showBreakdownBars ? (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3 text-xs">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Allocated of committed</span>
              <span className="font-medium text-foreground">{allocatedPct}%</span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuenow={allocatedPct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="h-full bg-primary/60 transition-all" style={{ width: `${allocatedPct}%` }} />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Disbursed of committed</span>
              <span className="font-medium text-foreground">{disbursedPct}%</span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuenow={disbursedPct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="h-full bg-primary transition-all" style={{ width: `${disbursedPct}%` }} />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
