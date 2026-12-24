import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";

import { HelperText } from "@/components/helper-text";
import { SectionHeading } from "@/components/section-heading";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  createWidget,
  IV_WIDGET_CATALOG,
  type IVWidgetInstance,
  type IVWidgetSurface,
  widgetsFor,
} from "@/lib/iv/widgets";

import { withConfig } from "./use-space";

const labelOf = (widget: IVWidgetInstance) =>
  IV_WIDGET_CATALOG.find((entry) => entry.type === widget.type)?.label ?? widget.type;

// The order, headings and settings of a page's widgets. The caller holds the
// list and saves it.
export function WidgetListEditor({
  widgets,
  onChange,
  renameable = true,
  settings,
}: {
  widgets: IVWidgetInstance[];
  onChange: (widgets: IVWidgetInstance[]) => void;
  renameable?: boolean;
  // Extra controls for a widget, beyond a callout's text.
  settings?: (widget: IVWidgetInstance, setConfig: (config: unknown) => void) => ReactNode;
}) {
  const move = (index: number, by: -1 | 1) => {
    const next = [...widgets];
    next.splice(index + by, 0, ...next.splice(index, 1));
    onChange(next);
  };

  return (
    <ul className="flex flex-col gap-2">
      {widgets.map((widget, index) => {
        const name = widget.title || labelOf(widget);
        const setConfig = (config: unknown) => onChange(withConfig(widgets, widget.id, config));
        return (
          <Card as="li" tone="inset" key={widget.id} className="flex flex-col gap-2 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                {renameable ? (
                  <Input
                    value={widget.title ?? ""}
                    onChange={(e) =>
                      onChange(widgets.map((w) => (w.id === widget.id ? { ...w, title: e.target.value } : w)))
                    }
                    placeholder={labelOf(widget)}
                    aria-label={`Heading for ${labelOf(widget)}`}
                    className="h-7 text-sm"
                  />
                ) : (
                  <p className="truncate text-sm font-medium">{name}</p>
                )}
                <HelperText size="xs">{labelOf(widget)}</HelperText>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={index === 0}
                  aria-label={`Move ${name} up`}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={index === widgets.length - 1}
                  aria-label={`Move ${name} down`}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${name}`}
                  onClick={() => onChange(widgets.filter((w) => w.id !== widget.id))}
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
            {widget.type === "markdown_callout" && (
              <Textarea
                rows={2}
                value={(widget as IVWidgetInstance<"markdown_callout">).config.body ?? ""}
                onChange={(e) => setConfig({ ...widget.config, body: e.target.value })}
                aria-label={`Text of ${name}`}
                placeholder="Callout Markdown…"
                className="text-xs"
              />
            )}
            {settings?.(widget, setConfig)}
          </Card>
        );
      })}
    </ul>
  );
}

// A fund's or venture's widget list, with a picker to add more.
export function SpaceWidgetsEditor({
  surface,
  widgets,
  onChange,
}: {
  surface: IVWidgetSurface;
  widgets: IVWidgetInstance[];
  onChange: (widgets: IVWidgetInstance[]) => void;
}) {
  const options = widgetsFor(surface);
  const [toAdd, setToAdd] = useState(options[0].type);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading as="h3" variant="small">
          Workspace Widgets ({widgets.length})
        </SectionHeading>
        <div className="flex items-center gap-2">
          <Select size="sm" value={toAdd} onValueChange={setToAdd} aria-label="Widget to add">
            {options.map(({ type, label }) => (
              <option key={type} value={type}>
                {label}
              </option>
            ))}
          </Select>
          <Button
            type="button"
            variant="primary"
            size="xs"
            onClick={() => onChange([...widgets, createWidget(toAdd, surface)])}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Widget
          </Button>
        </div>
      </div>
      {widgets.length === 0 && <HelperText size="xs">No widgets configured yet.</HelperText>}
      <WidgetListEditor widgets={widgets} onChange={onChange} />
    </div>
  );
}
