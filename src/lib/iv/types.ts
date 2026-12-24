// Shared client/server types and enum constants for the Intentional Ventures
// (IV) platform (docs/architecture-iv.md). Keep free of server-only imports so
// Client Components and Hono handlers share one contract.

import type { Access } from "@/lib/access";
import type { EventVisibility } from "@/lib/events";
import { isOneOf } from "@/lib/guards";

import type { IVWidgetInstance } from "./widgets";

export const IV_ENTITY_TYPES = ["fund", "venture", "org"] as const;
export type IVEntityType = (typeof IV_ENTITY_TYPES)[number];

export const IV_ENTITY_STAGES = ["idea", "proposal", "active", "closed"] as const;
export type IVEntityStage = (typeof IV_ENTITY_STAGES)[number];

export const IV_AFFILIATIONS = ["internal_iv", "external_peripheral"] as const;
export type IVAffiliation = (typeof IV_AFFILIATIONS)[number];

export const IV_MEMBER_ROLES = ["owner", "co_host", "member", "contributor"] as const;
export type IVMemberRole = (typeof IV_MEMBER_ROLES)[number];

export const IV_RELATION_TYPES = ["funded_by", "proposed_to", "sub_project_of", "partners_with"] as const;
export type IVRelationType = (typeof IV_RELATION_TYPES)[number];

export const IV_RELATION_STATUSES = ["pending", "approved", "active", "completed", "rejected"] as const;
export type IVRelationStatus = (typeof IV_RELATION_STATUSES)[number];

export const IV_DOCUMENT_TYPES = [
  "meeting_transcript",
  "meeting_summary",
  "pitch_deck",
  "article_link",
  "uploaded_file",
  "note",
  "story",
] as const;
export type IVDocumentType = (typeof IV_DOCUMENT_TYPES)[number];

export const IV_TRANSACTION_TYPES = [
  "inflow_donation",
  "conceptual_allocation",
  "disbursement",
  "return_unspent",
  "physical_transfer",
] as const;
export type IVTransactionType = (typeof IV_TRANSACTION_TYPES)[number];

export const IV_ROLES = ["member", "admin"] as const;
export type IVRole = (typeof IV_ROLES)[number];

export const IV_COMMENT_TARGETS = ["entity", "event", "document", "decision"] as const;
export type IVCommentTargetType = (typeof IV_COMMENT_TARGETS)[number];

export type IVViewerTier = "visitor" | "is_member" | "iv_participant" | "iv_admin";

export type IVFundMetadata = {
  currency?: string;
  totalCommitted?: number | null;
  totalAllocated?: number;
  totalDisbursed?: number;
  applicationLink?: string | null;
  applicationInstructions?: string | null;
};

export type IVVentureMetadata = {
  fundingGoal?: number | null;
  currentFundingReceived?: number;
  revenueGenerating?: boolean;
  externalLinks?: Array<{ label: string; url: string }>;
};

export type IVEntityMetadata = IVFundMetadata & IVVentureMetadata;

export type IVDashboardConfig = {
  widgets: IVWidgetInstance[];
};

export type IVViewerContext = {
  programId: string | null;
  programSlug: string | null;
  tier: IVViewerTier;
  isParticipant: boolean;
  isIVAdmin: boolean;
};

export type IVAtAGlanceStats = {
  activeMembers: number;
  fundsCount: number;
  activeFundsCount: number;
  venturesCount: number;
  internalVenturesCount: number;
  externalProjectsCount: number;
  seekingFundingCount: number;
  totalCommitted: number;
  totalAllocated: number;
  totalDisbursed: number;
};

export type IVPersonRef = {
  id: string;
  displayName: string | null;
  slug: string | null;
};

export type IVComputedFundFinancials = {
  committed: number;
  allocated: number;
  disbursed: number;
  remaining: number;
  targetAmount: number | null;
  currency: string;
};

export type IVEntitySummary = {
  id: string;
  entityType: IVEntityType;
  slug: string;
  title: string;
  subtitleOrThesis: string | null;
  coverImageUrl: string | null;
  themeColor: string | null;
  stage: IVEntityStage;
  affiliation: IVAffiliation;
  access: Access;
  metadata: IVEntityMetadata;
  financials?: IVComputedFundFinancials;
  approvedFunding?: number;
  disbursedFunding?: number;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
};

export type IVEntityMemberDetail = IVPersonRef & {
  role: IVMemberRole;
  joinedAt: string;
};

export type IVEntityRelationDetail = {
  id: string;
  direction: "outgoing" | "incoming";
  relationType: IVRelationType;
  status: IVRelationStatus;
  amount: string | null;
  // The one `amount` is in: that of the space the relation points to.
  currency: string;
  notes: string | null;
  otherEntity: {
    id: string;
    entityType: IVEntityType;
    slug: string;
    title: string;
    stage: IVEntityStage;
  };
};

export type IVDecisionSummary = {
  id: string;
  summary: string;
  rationale: string | null;
  decidedAt: string;
  eventId: string | null;
  taggedEntityIds: string[];
  access: Access;
  createdBy: IVPersonRef | null;
};

// An IS Web event owned by the IV program, with the meeting record IV adds.
export type IVEventSummary = {
  id: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  location: string | null;
  visibility: EventVisibility;
  miroBoardUrl: string | null;
  sharedNotesUrl: string | null;
  minutesMarkdown: string | null;
  recordingUrl: string | null;
  createdBy: IVPersonRef | null;
  taggedEntityIds: string[];
};

export type IVEntityDetail = IVEntitySummary & {
  bodyMarkdown: string;
  widgets: IVWidgetInstance[];
  members: IVEntityMemberDetail[];
  relations: IVEntityRelationDetail[];
  decisions: IVDecisionSummary[];
  events: IVEventSummary[];
  canEdit: boolean;
};

export type IVDocumentSummary = {
  id: string;
  slug: string;
  title: string;
  docType: IVDocumentType;
  markdownContent: string;
  externalUrl: string | null;
  storagePath: string | null;
  access: Access;
  taggedEntityIds: string[];
  eventId: string | null;
  uploadedBy: IVPersonRef | null;
  createdAt: string;
  updatedAt: string;
};

export type IVTransactionSummary = {
  id: string;
  transactionType: IVTransactionType;
  isPhysicalMovement: boolean;
  amount: string;
  currency: string;
  custodialAccountLabel: string | null;
  steward: IVPersonRef | null;
  sourceEntity: { id: string; slug: string; title: string } | null;
  targetEntity: { id: string; slug: string; title: string } | null;
  notes: string | null;
  occurredAt: string;
};

export type IVTreasurySummary = {
  totalInflows: number;
  totalConceptualAllocated: number;
  totalDisbursed: number;
  totalReturned: number;
  physicalBalance: number;
  transactions: IVTransactionSummary[];
};

export type IVCustodialAccountSummary = {
  label: string;
  inflows: number;
  disbursements: number;
  returned: number;
  transfers: number;
  netBalance: number;
  currency: string;
  transactionCount: number;
};

export type IVVentureFlowSummary = {
  ventureId: string;
  slug: string;
  title: string;
  allocated: number;
  disbursed: number;
};

export type IVFundFlowSummary = {
  fundId: string;
  slug: string;
  title: string;
  currency: string;
  inflows: number;
  conceptualAllocated: number;
  totalPool: number;
  allocatedToVentures: number;
  disbursed: number;
  returned: number;
  remaining: number;
  ventureFlows: IVVentureFlowSummary[];
};

export type IVPortalOverview = {
  viewer: IVViewerContext;
  stats: IVAtAGlanceStats;
  dashboardWidgets: IVWidgetInstance[];
  myEntities: IVEntitySummary[];
  recentDecisions: IVDecisionSummary[];
  upcomingEvents: IVEventSummary[];
};

export type IVEntityVersionSummary = {
  id: string;
  bodyMarkdown: string;
  widgets: IVWidgetInstance[];
  createdAt: string;
  editedBy: IVPersonRef | null;
};

export type IVCommentItem = {
  id: string;
  targetType: IVCommentTargetType;
  targetId: string;
  parentCommentId: string | null;
  body: string;
  createdAt: string;
  author: IVPersonRef & { avatarUrl: string | null };
  canDelete: boolean;
};

export type IVDocumentDetail = IVDocumentSummary & {
  downloadUrl: string | null;
  fileName: string | null;
  canEdit: boolean;
};

export type IVNetworkGraph = {
  viewerId: string;
  rootId: string;
  nodes: Array<{
    id: string;
    slug: string | null;
    displayName: string | null;
    avatarUrl: string | null;
  }>;
  edges: Array<{
    relatorId: string;
    relateeId: string;
    value: number;
  }>;
  entities: Array<{
    id: string;
    entityType: IVEntityType;
    slug: string;
    title: string;
    stage: IVEntityStage;
    memberCount: number;
    memberIds: string[];
  }>;
};

// Activity feed (docs/design-iv-activity-feed.md): one item per individual
// action, read from existing IV tables. The keys are stored in members'
// dashboard configs, so renaming one orphans saved choices.
export const IV_ACTIVITY_SOURCES = [
  "member_joined",
  "entity_created",
  "entity_joined",
  "entity_updated",
  "comment_posted",
  "document_added",
  "event_scheduled",
  "decision_recorded",
  "money_moved",
] as const;
export type IVActivitySource = (typeof IV_ACTIVITY_SOURCES)[number];

export const IV_ACTIVITY_SOURCE_LABELS: Record<IVActivitySource, string> = {
  member_joined: "New members",
  entity_created: "New funds and ventures",
  entity_joined: "People joining funds and ventures",
  entity_updated: "Page edits",
  comment_posted: "Comments",
  document_added: "Learning Commons documents",
  event_scheduled: "Meetings scheduled",
  decision_recorded: "Decisions",
  money_moved: "Money movements",
};

export const isIVActivitySource = (value: unknown): value is IVActivitySource => isOneOf(IV_ACTIVITY_SOURCES, value);

// Rendered as: <actor> <verb> <target> <detail>, then the date.
export type IVActivityItem = {
  id: string; // "<source>:<row key>", unique and stable across pages
  source: IVActivitySource;
  occurredAt: string;
  actor: IVPersonRef | null; // null: the person's account was deleted
  verb: string;
  target: { label: string; href: string } | null;
  detail?: string;
  detailAt?: string; // a date the detail refers to (a meeting's start), shown in the viewer's zone
};

export type IVActivityPage = {
  items: IVActivityItem[];
  nextCursor: string | null;
};

export type IVAdminMemberRow = {
  id: string;
  displayName: string | null;
  slug: string | null;
  avatarUrl: string | null;
  ivRole: IVRole;
  headline: string | null;
  assignedAt: string;
};
