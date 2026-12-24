"use client";

import { ArrowLeft, ArrowRight, Plus, X } from "lucide-react";
import { useState } from "react";

import { HelperText } from "@/components/helper-text";
import { SectionHeading } from "@/components/section-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { IVKanbanColumn, IVWidgetProps } from "@/lib/iv/widgets";

export function KanbanWidget({ widget, onUpdateConfig }: IVWidgetProps<"kanban_board">) {
  const columns = widget.config.columns ?? [];
  const canEdit = Boolean(onUpdateConfig);
  const [draftTitles, setDraftTitles] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  async function commitColumns(nextColumns: IVKanbanColumn[]) {
    if (!onUpdateConfig) return;
    setIsSaving(true);
    try {
      await onUpdateConfig({ columns: nextColumns });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleAddCard(colId: string) {
    const title = (draftTitles[colId] ?? "").trim();
    if (!title || !onUpdateConfig) return;

    const newItem = { id: crypto.randomUUID(), title };
    const nextColumns = columns.map((col) => (col.id === colId ? { ...col, items: [...col.items, newItem] } : col));
    setDraftTitles((prev) => ({ ...prev, [colId]: "" }));
    await commitColumns(nextColumns);
  }

  async function handleMoveCard(fromColIndex: number, itemId: string, direction: -1 | 1) {
    const toColIndex = fromColIndex + direction;
    if (toColIndex < 0 || toColIndex >= columns.length || !onUpdateConfig) return;

    const movingItem = columns[fromColIndex]?.items.find((item) => item.id === itemId);
    if (!movingItem) return;

    const nextColumns = columns.map((col, idx) => {
      if (idx === fromColIndex) {
        return { ...col, items: col.items.filter((item) => item.id !== itemId) };
      }
      if (idx === toColIndex) {
        return { ...col, items: [...col.items, movingItem] };
      }
      return col;
    });
    await commitColumns(nextColumns);
  }

  async function handleRemoveCard(colId: string, itemId: string) {
    if (!onUpdateConfig) return;
    const nextColumns = columns.map((col) =>
      col.id === colId ? { ...col, items: col.items.filter((item) => item.id !== itemId) } : col,
    );
    await commitColumns(nextColumns);
  }

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {columns.map((col, colIndex) => {
        const prevCol = colIndex > 0 ? columns[colIndex - 1] : null;
        const nextCol = colIndex < columns.length - 1 ? columns[colIndex + 1] : null;
        const draftValue = draftTitles[col.id] ?? "";

        return (
          <Card tone="inset" key={col.id} className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <SectionHeading as="h4" variant="label" className="text-xs">
                {col.title}
              </SectionHeading>
              <HelperText as="span" size="xs">
                {col.items.length}
              </HelperText>
            </div>

            {col.items.length === 0 ? (
              <HelperText size="xs">No items yet</HelperText>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {col.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-col gap-1.5 rounded border border-border bg-card p-2 text-xs text-card-foreground"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="leading-snug">{item.title}</span>
                      {item.tag ? (
                        <Badge variant="pill" className="shrink-0 bg-muted px-1.5 text-[10px] text-muted-foreground">
                          {item.tag}
                        </Badge>
                      ) : null}
                    </div>
                    {canEdit ? (
                      <div className="flex items-center justify-between gap-1 border-t border-border/60 pt-1">
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            disabled={!prevCol || isSaving}
                            aria-label={prevCol ? `Move ${item.title} to ${prevCol.title}` : "Cannot move left"}
                            title={prevCol ? `Move to ${prevCol.title}` : undefined}
                            onClick={() => void handleMoveCard(colIndex, item.id, -1)}
                          >
                            <ArrowLeft className="h-3 w-3" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            disabled={!nextCol || isSaving}
                            aria-label={nextCol ? `Move ${item.title} to ${nextCol.title}` : "Cannot move right"}
                            title={nextCol ? `Move to ${nextCol.title}` : undefined}
                            onClick={() => void handleMoveCard(colIndex, item.id, 1)}
                          >
                            <ArrowRight className="h-3 w-3" />
                          </Button>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          disabled={isSaving}
                          aria-label={`Remove ${item.title}`}
                          title="Remove card"
                          onClick={() => void handleRemoveCard(col.id, item.id)}
                        >
                          <X className="h-3 w-3" />
                        </Button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}

            {canEdit ? (
              <form
                className="mt-auto flex items-center gap-1 pt-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAddCard(col.id);
                }}
              >
                <Input
                  value={draftValue}
                  onChange={(e) => setDraftTitles((prev) => ({ ...prev, [col.id]: e.target.value }))}
                  placeholder={`Add to ${col.title}…`}
                  aria-label={`Add card to ${col.title}`}
                  disabled={isSaving}
                  className="h-7 text-xs"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="icon-sm"
                  disabled={isSaving || !draftValue.trim()}
                  aria-label={`Add card to ${col.title}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </form>
            ) : null}
          </Card>
        );
      })}
    </div>
  );
}
