import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

// Switches how a list is drawn, such as a grid or rows.
export function ViewToggle<Mode extends string>({
  mode,
  options,
  onChange,
}: {
  mode: Mode;
  options: readonly { mode: Mode; label: string; icon: LucideIcon }[];
  onChange: (mode: Mode) => void;
}) {
  return (
    <div data-slot="button-group" className="flex">
      {options.map(({ mode: option, label, icon: Icon }) => (
        <Button
          key={option}
          type="button"
          variant={mode === option ? "primary" : "ghost"}
          size="icon-sm"
          aria-label={label}
          title={label}
          aria-pressed={mode === option}
          onClick={() => onChange(option)}
        >
          <Icon />
        </Button>
      ))}
    </div>
  );
}
