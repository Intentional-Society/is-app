import { Panel } from "@xyflow/react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

// The "?" in the canvas corner and the tips it opens. A click, not hover, so
// touch devices can reach them.
export function WebGraphHints({ onReplayTour }: { onReplayTour: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Panel position="bottom-right" className="flex flex-row-reverse items-end gap-2">
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={open ? "Hide canvas tips" : "Show canvas tips"}
        aria-expanded={open}
        aria-controls="web-graph-hints"
        onClick={() => setOpen((o) => !o)}
        className="rounded-full border border-border bg-background/90 font-bold"
      >
        ?
      </Button>
      {open && (
        <div
          id="web-graph-hints"
          className="flex max-w-[18rem] flex-col gap-2 rounded border border-border bg-background/90 p-2 text-sm text-muted-foreground"
        >
          <ul className="flex flex-col gap-1">
            <li>Drag the background to pan.</li>
            <li>Drag a circle to reposition it.</li>
            <li>Scroll or pinch to zoom.</li>
            <li>Single-click a circle to highlight its path to you.</li>
            <li>Double-click a circle to open their profile.</li>
            <li>
              <span className="font-medium text-foreground">Friends-of-friends</span> adds your connections&apos;
              connections.
            </li>
            <li>
              Toggle <span className="font-medium text-foreground">1–4</span> to show only those relationship depths.
            </li>
          </ul>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onReplayTour();
            }}
            className="self-start text-foreground underline underline-offset-2 hover:text-primary"
          >
            Replay guided tour
          </button>
        </div>
      )}
    </Panel>
  );
}
