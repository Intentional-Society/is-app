import type { ComponentType } from "react";

import { HelperText } from "@/components/helper-text";
import { SectionHeading } from "@/components/section-heading";
import { Card } from "@/components/ui/card";
import type { IVWidgetInstance, IVWidgetProps, IVWidgetRuntimeContext, IVWidgetType } from "@/lib/iv/widgets";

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
import { WishesLinkWidget } from "./widgets/wishes-link-widget";

// Every widget type's component. A type added to IV_WIDGET_TYPES has to be added
// here to compile.
const WIDGETS: { [T in IVWidgetType]: ComponentType<IVWidgetProps<T>> } = {
  activity_feed: ActivityFeedWidget,
  at_a_glance: AtAGlanceWidget,
  financial_summary: FinancialSummaryWidget,
  linked_projects: EntityCardsWidget,
  members_roster: MembersRosterWidget,
  decision_log: DecisionLogWidget,
  kanban_board: KanbanWidget,
  meetings_list: MeetingsListWidget,
  offers_needs_stub: WishesLinkWidget,
  markdown_callout: MarkdownCalloutWidget,
  network_mini_map: NetworkMiniMapWidget,
};

function WidgetBody({ widget, ...props }: IVWidgetProps) {
  // A stored page can hold a type the code has since dropped.
  const Body = WIDGETS[widget.type] as ComponentType<IVWidgetProps> | undefined;
  if (!Body) {
    return (
      <HelperText size="xs">
        Unsupported widget type: <code>{widget.type}</code>
      </HelperText>
    );
  }
  return <Body widget={widget} {...props} />;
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
        <Card as="section" key={widget.id}>
          {widget.title ? (
            <SectionHeading as="h3" variant="card" className="mb-3">
              {widget.title}
            </SectionHeading>
          ) : null}
          <WidgetBody
            widget={widget}
            context={context}
            isEditing={isEditing}
            onUpdateConfig={onUpdateWidgetConfig && ((config) => onUpdateWidgetConfig(widget.id, config))}
          />
        </Card>
      ))}
    </div>
  );
}
