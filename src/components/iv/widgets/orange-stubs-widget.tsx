import Link from "next/link";

import { HelperText } from "@/components/helper-text";
import { Badge } from "@/components/ui/badge";
import { ORANGE_FEATURE_DEPENDENCIES } from "@/lib/iv/adapters";
import type { IVWidgetProps } from "@/lib/iv/widgets";

export function OrangeStubsWidget(_props: IVWidgetProps<"offers_needs_stub">) {
  const wishes = ORANGE_FEATURE_DEPENDENCIES.find((d) => d.key === "wishes");

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-background p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">IS Web Wishes & Offers Adapter</span>
        <Badge variant="pill" className="text-muted-foreground">
          IS Web (Orange)
        </Badge>
      </div>
      <HelperText size="xs">{wishes?.summary ?? "Connects to IS Web Wishes (#656) once shipped."}</HelperText>
      <div className="flex flex-wrap gap-3 pt-1 text-xs">
        <Link href="/iv/offers" className="underline hover:text-foreground">
          View Offers & Needs integration →
        </Link>
        <Link href="/intentions" className="text-muted-foreground underline hover:text-foreground">
          Current IS Web intentions →
        </Link>
      </div>
    </div>
  );
}
