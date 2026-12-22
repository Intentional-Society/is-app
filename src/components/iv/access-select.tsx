"use client";

import { ACCESS_AUDIENCES, type Access, type AccessAudience } from "@/lib/access";

// Who can see an IV object, as an authoring preset (docs/design-access-control.md).
// `entitiesLabel` names the "entities" preset for the context, such as
// "This venture's members".

const LABELS: Record<Exclude<AccessAudience, "entities">, string> = {
  public: "Public (anyone on the web)",
  web: "All IS Web members",
  program: "IV participants",
  only_me: "Only me",
};

export function accessLabel(access: Access, entitiesLabel: string): string {
  if (access.audience === "custom") return "Custom sharing";
  if (access.audience === "entities") return entitiesLabel;
  return LABELS[access.audience];
}

export function AccessSelect({
  id,
  value,
  onChange,
  entitiesLabel,
}: {
  id: string;
  value: AccessAudience | "custom";
  onChange: (audience: AccessAudience) => void;
  entitiesLabel: string;
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value as AccessAudience)}
      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {value === "custom" ? (
        <option value="custom" disabled>
          Custom sharing
        </option>
      ) : null}
      {ACCESS_AUDIENCES.map((audience) => (
        <option key={audience} value={audience}>
          {audience === "entities" ? entitiesLabel : LABELS[audience]}
        </option>
      ))}
    </select>
  );
}
