import { HelperText } from "@/components/helper-text";
import { Button } from "@/components/ui/button";
import { RELATION_VALUE_LABELS, type RelationValue } from "@/lib/relation-value";
import { cn } from "@/lib/utils";

// One 1–4 option of the relationship-strength picker: the number, its
// headline and its detail line. Shared by the relating dialog and the invite
// form.
export function RelationValueButton({
  value,
  selected,
  pending,
  disabled,
  onClick,
}: {
  value: RelationValue;
  selected: boolean;
  pending?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const { headline, detail } = RELATION_VALUE_LABELS[value];
  return (
    <Button
      type="button"
      variant={selected ? "secondary" : "primary"}
      className="h-auto justify-start gap-3 px-3 py-2 text-left whitespace-normal"
      disabled={disabled}
      aria-pressed={selected}
      onClick={onClick}
    >
      <span className="text-lg font-bold tabular-nums">{value}</span>
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold">{headline}</span>
        {/* The selected value renders as `secondary` (dark teal fill), where
            muted-foreground gray is unreadable; the detail line switches to the
            light on-fill color in that state. */}
        <span className={cn("text-sm leading-snug", selected ? "text-primary-foreground/80" : "text-muted-foreground")}>
          {detail}
        </span>
      </span>
      {pending && (
        <HelperText as="span" className="ml-auto">
          …
        </HelperText>
      )}
    </Button>
  );
}
