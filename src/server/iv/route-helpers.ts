import type { Context, MiddlewareHandler } from "hono";

import type { IVViewerContext } from "@/lib/iv/types";

import type { ApiVariables } from "../auth-middleware";
import { type ResolvedIVViewer, resolveIVProgram, resolveIVViewer } from "./access";

// What the IV route files share. Kept apart from access.ts, whose
// resolveIVProgram the tests replace.

export type IVVariables = ApiVariables & { ivViewer: ResolvedIVViewer };

// Works out who the caller is within the IV program, for every /api/iv route.
export const withIVViewer: MiddlewareHandler<{ Variables: IVVariables }> = async (c, next) => {
  c.set("ivViewer", await resolveIVViewer(await resolveIVProgram(), c.get("user")));
  return next();
};

// What a response tells the client about its viewer.
export const viewerSummary = ({
  tier,
  isParticipant,
  isIVAdmin,
}: ResolvedIVViewer): Pick<IVViewerContext, "tier" | "isParticipant" | "isIVAdmin"> => ({
  tier,
  isParticipant,
  isIVAdmin,
});

const ERROR_STATUS = {
  invalid_input: 400,
  forbidden: 403,
  not_participant: 403,
  not_found: 404,
  // No program has the IV feature.
  not_configured: 404,
  last_owner: 409,
} as const;

// Answers an IV operation's { error }.
export const ivError = <E extends keyof typeof ERROR_STATUS>(c: Context, { error }: { error: E }) =>
  c.json({ error }, ERROR_STATUS[error]);
