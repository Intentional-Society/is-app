import { Hono } from "hono";

import { isUuid } from "@/lib/guards";
import { IV_ROLES, IV_TRANSACTION_TYPES } from "@/lib/iv/types";
import { IV_WIDGET_TYPES } from "@/lib/iv/widgets";

import { jsonBody } from "../http";
import { flag, invalid, line, objectParser, oneOf, type Reader, uuid } from "../parse";
import { enrollIVMember, injectWidgetGlobally, listIVAdminMembers, updateIVMemberRole } from "./admin";
import { amount, isoDate, optionalLine } from "./parsers";
import { type IVVariables, ivError, viewerSummary } from "./route-helpers";
import { exportIVTreasuryCsv, getIVTreasurySummary, recordIVTransaction } from "./treasury";

const positiveAmount: Reader<string> = (value) =>
  Number(amount(value)) > 0 ? amount(value) : invalid("must be more than zero");

const currency: Reader<string> = (value) => {
  const code = line()(value).toUpperCase();
  return /^[A-Z]{3,10}$/.test(code) ? code : invalid("must be a 3-10 letter currency code");
};

// Selects and date inputs send "" for no choice.
const optional =
  <T>(read: Reader<T>): Reader<T | null> =>
  (value) =>
    value === null || value === "" ? null : read(value);

const parseCreateTransaction = objectParser(
  { transactionType: oneOf(IV_TRANSACTION_TYPES), isPhysicalMovement: flag, amount: positiveAmount },
  {
    currency,
    custodialAccountLabel: optionalLine(120),
    stewardId: optional(uuid),
    sourceProfileId: optional(uuid),
    sourceEntityId: optional(uuid),
    targetEntityId: optional(uuid),
    notes: optionalLine(2000),
    occurredAt: optional(isoDate),
  },
);

const ivRole = oneOf(IV_ROLES);
const headline = optionalLine(200);
const parseEnrollMember = objectParser({ profileId: uuid }, { ivRole, headline });
const parseUpdateMemberRole = objectParser({ ivRole }, { headline });

const parseInjectWidget = objectParser(
  { entityType: oneOf(["fund", "venture"]), widgetType: oneOf(IV_WIDGET_TYPES) },
  { title: optionalLine(120) },
);

export const treasuryRoutes = new Hono<{ Variables: IVVariables }>()
  .get("/", async (c) => {
    const viewer = c.get("ivViewer");
    const result = await getIVTreasurySummary(viewer);
    if ("error" in result) return ivError(c, result);
    return c.json({
      viewer: viewerSummary(viewer),
      treasury: result.treasury,
      custodialAccounts: result.custodialAccounts,
      fundFlows: result.fundFlows,
      canRecordTransactions: result.canRecordTransactions,
    });
  })
  .post("/transactions", jsonBody(parseCreateTransaction), async (c) => {
    const viewer = c.get("ivViewer");
    const result = await recordIVTransaction(viewer, { currency: "USD", ...c.req.valid("json") });
    if ("error" in result) return ivError(c, result);
    return c.json({ transaction: result.transaction }, 201);
  })
  .get("/export.csv", async (c) => {
    const viewer = c.get("ivViewer");
    const result = await exportIVTreasuryCsv(viewer);
    if ("error" in result) return ivError(c, result);
    return c.body(result.csv, 200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="iv-treasury-ledger.csv"',
    });
  })
  .get("/admin/members", async (c) => {
    const viewer = c.get("ivViewer");
    const result = await listIVAdminMembers(viewer);
    if ("error" in result) return ivError(c, result);
    return c.json({ members: result.members });
  })
  .post("/admin/members", jsonBody(parseEnrollMember), async (c) => {
    const viewer = c.get("ivViewer");
    const result = await enrollIVMember(viewer, { ivRole: "member", ...c.req.valid("json") });
    if ("error" in result) return ivError(c, result);
    return c.json({ member: result.member });
  })
  .patch("/admin/members/:profileId", jsonBody(parseUpdateMemberRole), async (c) => {
    const profileId = c.req.param("profileId");
    if (!isUuid(profileId)) return c.json({ error: "profileId must be a UUID" }, 400);
    const viewer = c.get("ivViewer");
    const result = await updateIVMemberRole(viewer, profileId, c.req.valid("json"));
    if ("error" in result) return ivError(c, result);
    return c.json({ member: result.member });
  })
  .post("/admin/inject-widget", jsonBody(parseInjectWidget), async (c) => {
    const viewer = c.get("ivViewer");
    const result = await injectWidgetGlobally(viewer, c.req.valid("json"));
    if ("error" in result) return ivError(c, result);
    return c.json({ updatedCount: result.updatedCount });
  });
