import { HelperText } from "@/components/helper-text";
import { ProgressBar, percentOf } from "@/components/iv/stat";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatMoney } from "@/lib/iv/money";
import type { IVWidgetProps } from "@/lib/iv/widgets";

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

  const allocatedPct = percentOf(allocated, committed);
  const disbursedPct = percentOf(disbursed, committed);
  const showBreakdownBars = widget.config.showBreakdownBars ?? true;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <Badge
          variant="pill"
          className="inline-flex items-center gap-1.5 bg-background px-2.5 font-medium text-foreground"
        >
          Currency: {currency}
        </Badge>
        <div className="flex flex-wrap items-center gap-3">
          {targetAmount !== null && targetAmount !== committed ? (
            <span>Target: {formatMoney(targetAmount, currency)}</span>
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
        <Card tone="inset">
          <HelperText size="xs">Committed</HelperText>
          <p className="text-lg font-semibold">{formatMoney(committed, currency)}</p>
        </Card>
        <Card tone="inset">
          <HelperText size="xs">Allocated</HelperText>
          <p className="text-lg font-semibold">{formatMoney(allocated, currency)}</p>
        </Card>
        <Card tone="inset">
          <HelperText size="xs">Disbursed</HelperText>
          <p className="text-lg font-semibold">{formatMoney(disbursed, currency)}</p>
        </Card>
        <Card tone="inset">
          <HelperText size="xs">Remaining</HelperText>
          <p className="text-lg font-semibold">{formatMoney(remaining, currency)}</p>
        </Card>
      </div>

      {showBreakdownBars ? (
        <Card tone="inset" className="flex flex-col gap-2 text-xs">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Allocated of committed</span>
              <span className="font-medium text-foreground">{allocatedPct}%</span>
            </div>
            <ProgressBar label="Allocated of committed" percent={allocatedPct} barClassName="bg-primary/60" />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Disbursed of committed</span>
              <span className="font-medium text-foreground">{disbursedPct}%</span>
            </div>
            <ProgressBar label="Disbursed of committed" percent={disbursedPct} />
          </div>
        </Card>
      ) : null}
    </div>
  );
}
