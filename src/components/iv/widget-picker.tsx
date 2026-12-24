import { HelperText } from "@/components/helper-text";
import { cn } from "@/lib/utils";

type Option<T extends string> = { type: T; label: string; description: string };

// Tick the widgets a space or dashboard has.
export function WidgetPicker<T extends string>({
  legend,
  options,
  isSelected,
  onToggle,
}: {
  legend: string;
  options: readonly Option<T>[];
  isSelected: (type: T) => boolean;
  onToggle: (type: T) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map(({ type, label, description }) => (
          <label
            key={type}
            className={cn(
              "flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition-colors",
              isSelected(type) ? "border-primary/50 bg-accent/50" : "border-border bg-background hover:bg-muted/40",
            )}
          >
            <input
              type="checkbox"
              checked={isSelected(type)}
              onChange={() => onToggle(type)}
              className="mt-0.5 size-4 accent-primary"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-medium leading-tight">{label}</span>
              <HelperText as="span" size="xs">
                {description}
              </HelperText>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
