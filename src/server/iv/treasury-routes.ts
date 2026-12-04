import { Hono } from "hono";
import { validator } from "hono/validator";

import { IV_ROLES, IV_TRANSACTION_TYPES, type IVRole, type IVTransactionType } from "@/lib/iv/types";
import { IV_WIDGET_TYPES, type IVWidgetType } from "@/lib/iv/widgets";

import { type ApiVariables, isUuid } from "../auth-middleware";
import { asObject, NOT_AN_OBJECT, type Parsed } from "../parse";
import { resolveIVProgram, resolveIVViewer } from "./access";
import { enrollIVMember, injectWidgetGlobally, listIVAdminMembers, updateIVMemberRole } from "./admin";
import {
  type CreateIVTransactionInput,
  exportIVTreasuryCsv,
  getIVTreasurySummary,
  recordIVTransaction,
} from "./treasury";

const JSON_MEDIA_TYPE = /^application\/([\w.-]+\+)?json$/i;
const AMOUNT_RE = /^\d+(\.\d{1,2})?$/;
const CURRENCY_RE = /^[A-Za-z]{3,10}$/;

const jsonBody = <T extends object>(parse: (body: unknown) => Parsed<T>) =>
  validator("json", (body, c) => {
    const mediaType = c.req.header("content-type")?.split(";")[0].trim() ?? "";
    if (!JSON_MEDIA_TYPE.test(mediaType)) return c.json({ error: "Content-Type must be application/json" }, 400);
    const parsed = parse(body);
    if ("error" in parsed) return c.json({ error: (parsed as { error: string }).error }, 400);
    return parsed;
  });

const isOneOf = <T extends string>(allowed: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value);

function parseOptionalUuid(value: unknown, field: string): Parsed<{ value: string | null | undefined }> {
  if (value === undefined) return { value: undefined };
  if (value === null || value === "") return { value: null };
  if (!isUuid(value)) return { error: `${field} must be a UUID` };
  return { value };
}

function parseOptionalString(
  value: unknown,
  field: string,
  maxLen: number,
): Parsed<{ value: string | null | undefined }> {
  if (value === undefined) return { value: undefined };
  if (value === null) return { value: null };
  if (typeof value !== "string") return { error: `${field} must be a string or null` };
  const trimmed = value.trim();
  if (trimmed.length > maxLen) return { error: `${field} must be ${maxLen} characters or fewer` };
  return { value: trimmed || null };
}

function parseCreateTransaction(body: unknown): Parsed<CreateIVTransactionInput> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;

  if (!isOneOf(IV_TRANSACTION_TYPES, obj.transactionType)) {
    return { error: "invalid transactionType" };
  }
  if (typeof obj.isPhysicalMovement !== "boolean") {
    return { error: "isPhysicalMovement must be a boolean" };
  }
  if (typeof obj.amount !== "string") {
    return { error: "amount must be a positive decimal string" };
  }
  const amount = obj.amount.trim();
  if (!AMOUNT_RE.test(amount) || Number(amount) <= 0) {
    return { error: "amount must be a positive decimal with up to 2 decimal places" };
  }

  let currency = "USD";
  if (obj.currency !== undefined) {
    if (typeof obj.currency !== "string" || !CURRENCY_RE.test(obj.currency.trim())) {
      return { error: "currency must be a 3-10 letter currency code" };
    }
    currency = obj.currency.trim().toUpperCase();
  }

  const custodialAccountLabel = parseOptionalString(obj.custodialAccountLabel, "custodialAccountLabel", 120);
  if ("error" in custodialAccountLabel) return custodialAccountLabel;

  const stewardId = parseOptionalUuid(obj.stewardId, "stewardId");
  if ("error" in stewardId) return stewardId;

  const sourceProfileId = parseOptionalUuid(obj.sourceProfileId, "sourceProfileId");
  if ("error" in sourceProfileId) return sourceProfileId;

  const sourceEntityId = parseOptionalUuid(obj.sourceEntityId, "sourceEntityId");
  if ("error" in sourceEntityId) return sourceEntityId;

  const targetEntityId = parseOptionalUuid(obj.targetEntityId, "targetEntityId");
  if ("error" in targetEntityId) return targetEntityId;

  const notes = parseOptionalString(obj.notes, "notes", 2000);
  if ("error" in notes) return notes;

  let occurredAt: string | null | undefined;
  if (obj.occurredAt !== undefined && obj.occurredAt !== null && obj.occurredAt !== "") {
    if (typeof obj.occurredAt !== "string" || Number.isNaN(Date.parse(obj.occurredAt))) {
      return { error: "occurredAt must be a valid ISO date string" };
    }
    occurredAt = obj.occurredAt;
  }

  return {
    transactionType: obj.transactionType as IVTransactionType,
    isPhysicalMovement: obj.isPhysicalMovement,
    amount,
    currency,
    custodialAccountLabel: custodialAccountLabel.value,
    stewardId: stewardId.value,
    sourceProfileId: sourceProfileId.value,
    sourceEntityId: sourceEntityId.value,
    targetEntityId: targetEntityId.value,
    notes: notes.value,
    occurredAt,
  };
}

function parseEnrollMember(body: unknown): Parsed<{ profileId: string; ivRole: IVRole; headline?: string | null }> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (!isUuid(obj.profileId)) return { error: "profileId must be a UUID" };
  const ivRole: IVRole = obj.ivRole === undefined ? "member" : isOneOf(IV_ROLES, obj.ivRole) ? obj.ivRole : "member";
  if (obj.ivRole !== undefined && !isOneOf(IV_ROLES, obj.ivRole)) {
    return { error: "ivRole must be member or admin" };
  }
  const headline = parseOptionalString(obj.headline, "headline", 200);
  if ("error" in headline) return headline;

  return {
    profileId: obj.profileId,
    ivRole,
    headline: headline.value,
  };
}

function parseUpdateMemberRole(body: unknown): Parsed<{ ivRole: IVRole; headline?: string | null }> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (!isOneOf(IV_ROLES, obj.ivRole)) {
    return { error: "ivRole must be member or admin" };
  }
  const headline = parseOptionalString(obj.headline, "headline", 200);
  if ("error" in headline) return headline;

  return {
    ivRole: obj.ivRole,
    headline: headline.value,
  };
}

function parseInjectWidget(
  body: unknown,
): Parsed<{ entityType: "fund" | "venture"; widgetType: IVWidgetType; title?: string | null }> {
  const obj = asObject(body);
  if (!obj) return NOT_AN_OBJECT;
  if (obj.entityType !== "fund" && obj.entityType !== "venture") {
    return { error: "entityType must be fund or venture" };
  }
  if (!isOneOf(IV_WIDGET_TYPES, obj.widgetType)) {
    return { error: "invalid widgetType" };
  }
  const title = parseOptionalString(obj.title, "title", 120);
  if ("error" in title) return title;

  return {
    entityType: obj.entityType,
    widgetType: obj.widgetType,
    title: title.value,
  };
}

export const treasuryRoutes = new Hono<{ Variables: ApiVariables }>()
  .get("/", async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await getIVTreasurySummary(viewer);
    if ("error" in result) return c.json({ error: result.error }, 403);
    return c.json({
      viewer: { tier: viewer.tier, isParticipant: viewer.isParticipant, isIVAdmin: viewer.isIVAdmin },
      treasury: result.treasury,
      custodialAccounts: result.custodialAccounts,
      fundFlows: result.fundFlows,
      canRecordTransactions: result.canRecordTransactions,
    });
  })
  .post("/transactions", jsonBody(parseCreateTransaction), async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await recordIVTransaction(viewer, c.req.valid("json"));
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : 400;
      return c.json({ error: result.error }, status);
    }
    return c.json({ transaction: result.transaction }, 201);
  })
  .get("/export.csv", async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await exportIVTreasuryCsv(viewer);
    if ("error" in result) return c.json({ error: result.error }, 403);
    return c.body(result.csv, 200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="iv-treasury-ledger.csv"',
    });
  })
  .get("/admin/members", async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await listIVAdminMembers(viewer);
    if ("error" in result) {
      return c.json({ error: result.error }, result.error === "forbidden" ? 403 : 400);
    }
    return c.json({ members: result.members });
  })
  .post("/admin/members", jsonBody(parseEnrollMember), async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await enrollIVMember(viewer, c.req.valid("json"));
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "not_found" ? 404 : 400;
      return c.json({ error: result.error }, status);
    }
    return c.json({ member: result.member });
  })
  .patch("/admin/members/:profileId", jsonBody(parseUpdateMemberRole), async (c) => {
    const profileId = c.req.param("profileId");
    if (!isUuid(profileId)) return c.json({ error: "profileId must be a UUID" }, 400);
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await updateIVMemberRole(viewer, profileId, c.req.valid("json"));
    if ("error" in result) {
      const status = result.error === "forbidden" ? 403 : result.error === "not_found" ? 404 : 400;
      return c.json({ error: result.error }, status);
    }
    return c.json({ member: result.member });
  })
  .post("/admin/inject-widget", jsonBody(parseInjectWidget), async (c) => {
    const program = await resolveIVProgram();
    const viewer = await resolveIVViewer(program, c.get("user"));
    const result = await injectWidgetGlobally(viewer, c.req.valid("json"));
    if ("error" in result) {
      return c.json({ error: result.error }, result.error === "forbidden" ? 403 : 400);
    }
    return c.json({ updatedCount: result.updatedCount });
  });
