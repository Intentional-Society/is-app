import { HelperText } from "@/components/helper-text";
import type { IVWidgetInstance, IVWidgetRuntimeContext } from "@/lib/iv/widgets";

import { ActivityFeedWidget } from "./widgets/activity-feed-widget";
import { AtAGlanceWidget } from "./widgets/at-a-glance-widget";
import { DecisionLogWidget } from "./widgets/decision-log-widget";
import { EntityCardsWidget } from "./widgets/entity-cards-widget";
import { FinancialSummaryWidget } from "./widgets/financial-summary-widget";
import { KanbanWidget } from "./widgets/kanban-widget";
import { MarkdownCalloutWidget } from "./widgets/markdown-callout-widget";
import { MeetingsListWidget } from "./widgets/meetings-list-widget";
import { MembersRosterWidget } from "./widgets/members-roster-widget";
import { NetworkMiniMapWidget } from "./widgets/network-mini-map-widget";
import { OrangeStubsWidget } from "./widgets/orange-stubs-widget";

function renderWidgetBody(
  widget: IVWidgetInstance,
  context: IVWidgetRuntimeContext,
  isEditing?: boolean,
  onUpdateWidgetConfig?: (widgetId: string, nextConfig: unknown) => void | Promise<void>,
) {
  const onUpdateConfig = onUpdateWidgetConfig
    ? (nextConfig: unknown) => onUpdateWidgetConfig(widget.id, nextConfig)
    : undefined;

  switch (widget.type) {
    case "activity_feed":
      return (
        <ActivityFeedWidget
          widget={widget as IVWidgetInstance<"activity_feed">}
          context={context}
          isEditing={isEditing}
          onUpdateConfig={onUpdateConfig}
        />
      );
    case "at_a_glance":
      return (
        <AtAGlanceWidget
          widget={widget as IVWidgetInstance<"at_a_glance">}
          context={context}
          isEditing={isEditing}
          onUpdateConfig={onUpdateConfig}
        />
      );
    case "financial_summary":
      return (
        <FinancialSummaryWidget
          widget={widget as IVWidgetInstance<"financial_summary">}
          context={context}
          isEditing={isEditing}
          onUpdateConfig={onUpdateConfig}
        />
      );
    case "linked_projects":
      return (
        <EntityCardsWidget
          widget={widget as IVWidgetInstance<"linked_projects">}
          context={context}
          isEditing={isEditing}
          onUpdateConfig={onUpdateConfig}
        />
      );
    case "members_roster":
      return (
        <MembersRosterWidget
          widget={widget as IVWidgetInstance<"members_roster">}
          context={context}
          isEditing={isEditing}
          onUpdateConfig={onUpdateConfig}
        />
      );
    case "decision_log":
      return (
        <DecisionLogWidget
          widget={widget as IVWidgetInstance<"decision_log">}
          context={context}
          isEditing={isEditing}
          onUpdateConfig={onUpdateConfig}
        />
      );
    case "kanban_board":
      return (
        <KanbanWidget
          widget={widget as IVWidgetInstance<"kanban_board">}
          context={context}
          isEditing={isEditing}
          onUpdateConfig={onUpdateConfig}
        />
      );
    case "meetings_list":
      return (
        <MeetingsListWidget
          widget={widget as IVWidgetInstance<"meetings_list">}
          context={context}
          isEditing={isEditing}
          onUpdateConfig={onUpdateConfig}
        />
      );
    case "offers_needs_stub":
      return (
        <OrangeStubsWidget
          widget={widget as IVWidgetInstance<"offers_needs_stub">}
          context={context}
          isEditing={isEditing}
          onUpdateConfig={onUpdateConfig}
        />
      );
    case "markdown_callout":
      return (
        <MarkdownCalloutWidget
          widget={widget as IVWidgetInstance<"markdown_callout">}
          context={context}
          isEditing={isEditing}
          onUpdateConfig={onUpdateConfig}
        />
      );
    case "network_mini_map":
      return (
        <NetworkMiniMapWidget
          widget={widget as IVWidgetInstance<"network_mini_map">}
          context={context}
          isEditing={isEditing}
          onUpdateConfig={onUpdateConfig}
        />
      );
    default:
      return (
        <HelperText size="xs">
          Unsupported widget type: <code>{String((widget as { type: unknown }).type)}</code>
        </HelperText>
      );
  }
}

export function WidgetRenderer({
  widgets,
  context,
  isEditing = false,
  onUpdateWidgetConfig,
}: {
  widgets: IVWidgetInstance[];
  context: IVWidgetRuntimeContext;
  isEditing?: boolean;
  onUpdateWidgetConfig?: (widgetId: string, nextConfig: unknown) => void | Promise<void>;
}) {
  if (widgets.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-4">
      {widgets.map((widget) => (
        <section key={widget.id} className="rounded-xl border border-border bg-card p-5">
          {widget.title ? <h3 className="mb-3 text-base font-semibold text-card-foreground">{widget.title}</h3> : null}
          {renderWidgetBody(widget, context, isEditing, onUpdateWidgetConfig)}
        </section>
      ))}
    </div>
  );
}
