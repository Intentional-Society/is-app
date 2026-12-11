// Modular widget contract for IV pages and personal dashboards
// (docs/architecture-iv.md). Contributors add new widgets by registering a
// config shape here and a renderer in src/components/iv/widgets/.

import type {
  IVActivitySource,
  IVAtAGlanceStats,
  IVDecisionSummary,
  IVEntityDetail,
  IVEntitySummary,
  IVSessionSummary,
} from "./types";

export const IV_WIDGET_TYPES = [
  "activity_feed",
  "at_a_glance",
  "financial_summary",
  "linked_projects",
  "members_roster",
  "decision_log",
  "kanban_board",
  "meetings_list",
  "offers_needs_stub",
  "markdown_callout",
  "network_mini_map",
] as const;

export type IVWidgetType = (typeof IV_WIDGET_TYPES)[number];
export type IVWidgetSurface = "dashboard" | "fund" | "venture" | "org";

export type IVKanbanColumn = {
  id: string;
  title: string;
  items: Array<{ id: string; title: string; tag?: string }>;
};

export type IVWidgetConfigMap = {
  // Absent = every source (docs/design-iv-activity-feed.md).
  activity_feed: { sources?: IVActivitySource[] };
  at_a_glance: { showFinancials?: boolean };
  financial_summary: { showBreakdownBars?: boolean };
  linked_projects: { filterRelation?: "all" | "funded_by" | "proposed_to" };
  members_roster: { showRoles?: boolean };
  decision_log: { maxItems?: number };
  kanban_board: { columns: IVKanbanColumn[] };
  meetings_list: { maxItems?: number };
  offers_needs_stub: { heading?: string };
  markdown_callout: { body: string; tone?: "neutral" | "accent" };
  network_mini_map: { maxNodes?: number };
};

export type IVWidgetInstance<TType extends IVWidgetType = IVWidgetType> = {
  id: string;
  type: TType;
  title?: string;
  config: IVWidgetConfigMap[TType];
};

export type IVWidgetCatalogEntry = {
  type: IVWidgetType;
  label: string;
  description: string;
  surfaces: readonly IVWidgetSurface[];
};

export const IV_WIDGET_CATALOG: readonly IVWidgetCatalogEntry[] = [
  {
    type: "activity_feed",
    label: "Activity Feed",
    description: "What IVers did most recently: joins, new spaces, comments, documents, meetings, decisions, money.",
    surfaces: ["dashboard"],
  },
  {
    type: "at_a_glance",
    label: "IV At-a-Glance",
    description: "Active IVers, Funds balances, and Ventures by stage.",
    surfaces: ["dashboard"],
  },
  {
    type: "financial_summary",
    label: "Financial Summary",
    description: "Committed, allocated, disbursed, and remaining balances for a Fund.",
    surfaces: ["fund"],
  },
  {
    type: "linked_projects",
    label: "Linked Ventures & Funds",
    description: "Connected Ventures funded by or proposed to this space.",
    surfaces: ["fund", "venture", "dashboard"],
  },
  {
    type: "members_roster",
    label: "Hosts & Members",
    description: "Owners, co-hosts, members, and contributors linked to IS Web profiles.",
    surfaces: ["fund", "venture", "org"],
  },
  {
    type: "decision_log",
    label: "Decision Log",
    description: "Recent tagged decisions surfaced from IV sessions and entity logs.",
    surfaces: ["fund", "venture", "dashboard"],
  },
  {
    type: "kanban_board",
    label: "Update Kanban",
    description: "Lightweight To Do / In Progress / Done board for entity coordination.",
    surfaces: ["fund", "venture"],
  },
  {
    type: "meetings_list",
    label: "Meetings & Sessions",
    description: "Upcoming and past sessions tagged to this space.",
    surfaces: ["fund", "venture", "dashboard"],
  },
  {
    type: "offers_needs_stub",
    label: "Offers & Needs (IS Web Wishes)",
    description: "Adapter slot connecting to IS Web's Wishes & Offers module (#656).",
    surfaces: ["dashboard", "venture"],
  },
  {
    type: "markdown_callout",
    label: "Notes / Callout",
    description: "Editable Markdown callout block for principles, links, or status updates.",
    surfaces: ["dashboard", "fund", "venture", "org"],
  },
  {
    type: "network_mini_map",
    label: "Network Mini-Map",
    description: "Local relational graph of IS Web members participating in this Fund or Venture.",
    surfaces: ["fund", "venture"],
  },
];

// Shared runtime context passed into every widget component.
export type IVWidgetRuntimeContext = {
  entity?: IVEntityDetail;
  stats?: IVAtAGlanceStats;
  entities?: IVEntitySummary[];
  decisions?: IVDecisionSummary[];
  sessions?: IVSessionSummary[];
};

export type IVWidgetProps<TType extends IVWidgetType = IVWidgetType> = {
  widget: IVWidgetInstance<TType>;
  context: IVWidgetRuntimeContext;
  isEditing?: boolean;
  onUpdateConfig?: (nextConfig: IVWidgetConfigMap[TType]) => void | Promise<void>;
};

export const defaultFundWidgets = (): IVWidgetInstance[] => [
  { id: "fund-fin", type: "financial_summary", title: "Fund Balance", config: { showBreakdownBars: true } },
  {
    id: "fund-projects",
    type: "linked_projects",
    title: "Funded & Proposed Ventures",
    config: { filterRelation: "all" },
  },
  { id: "fund-members", type: "members_roster", title: "Fund Stewards & Members", config: { showRoles: true } },
  { id: "fund-decisions", type: "decision_log", title: "Decision Log", config: { maxItems: 5 } },
];

export const defaultVentureWidgets = (): IVWidgetInstance[] => [
  { id: "venture-members", type: "members_roster", title: "Team & Contributors", config: { showRoles: true } },
  {
    id: "venture-kanban",
    type: "kanban_board",
    title: "Status Board",
    config: {
      columns: [
        { id: "todo", title: "To Do", items: [] },
        { id: "in-progress", title: "In Progress", items: [] },
        { id: "done", title: "Done", items: [] },
      ],
    },
  },
  { id: "venture-linked", type: "linked_projects", title: "Funding & Links", config: { filterRelation: "all" } },
  { id: "venture-decisions", type: "decision_log", title: "Decision Log", config: { maxItems: 5 } },
];

export const defaultDashboardWidgets = (): IVWidgetInstance[] => [
  { id: "dash-activity", type: "activity_feed", title: "Activity Feed", config: {} },
  { id: "dash-glance", type: "at_a_glance", title: "IV At-a-Glance", config: { showFinancials: true } },
  { id: "dash-decisions", type: "decision_log", title: "Recent Decisions", config: { maxItems: 5 } },
  { id: "dash-meetings", type: "meetings_list", title: "Upcoming Sessions", config: { maxItems: 4 } },
  { id: "dash-offers", type: "offers_needs_stub", title: "Offers & Needs", config: {} },
];
