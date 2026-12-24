import { HelperText } from "@/components/helper-text";
import { Card } from "@/components/ui/card";
import type { IVEntitySummary } from "@/lib/iv/types";

// Checkboxes for choosing among funds, ventures and organizations.
export function SpacePicker({
  legend,
  spaces,
  selectedIds,
  onChange,
}: {
  legend: string;
  spaces: IVEntitySummary[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      {spaces.length === 0 ? (
        <HelperText size="xs">No Funds or Ventures available.</HelperText>
      ) : (
        <Card tone="inset" className="grid max-h-36 gap-1.5 overflow-y-auto p-2.5 sm:grid-cols-2">
          {spaces.map(({ id, title, entityType }) => (
            <label key={id} className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={selectedIds.includes(id)}
                onChange={(e) =>
                  onChange(e.target.checked ? [...selectedIds, id] : selectedIds.filter((other) => other !== id))
                }
                className="h-3.5 w-3.5 accent-primary"
              />
              <span className="truncate">
                {title} <span className="capitalize text-muted-foreground">({entityType})</span>
              </span>
            </label>
          ))}
        </Card>
      )}
    </fieldset>
  );
}
