import { Markdown } from "@/components/markdown";
import type { IVWidgetProps } from "@/lib/iv/widgets";
import { cn } from "@/lib/utils";

export function MarkdownCalloutWidget({ widget }: IVWidgetProps<"markdown_callout">) {
  const tone = widget.config.tone ?? "neutral";
  return (
    <div
      className={cn(
        "rounded-lg border p-3",
        tone === "accent" ? "border-primary/40 bg-accent/40" : "border-border bg-background",
      )}
    >
      <Markdown>{widget.config.body ?? ""}</Markdown>
    </div>
  );
}
