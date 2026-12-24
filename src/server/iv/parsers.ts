import { type AccessInput, parseAccessInput } from "@/lib/access";
import { isHttpUrl } from "@/lib/guards";
import { isAmount } from "@/lib/iv/money";
import { IV_AFFILIATIONS, IV_ENTITY_STAGES } from "@/lib/iv/types";
import type { IVWidgetInstance } from "@/lib/iv/widgets";

import { flag, invalid, line, listOf, nested, nullable, objectParser, oneOf, type Reader, text, uuid } from "../parse";
import { sanitizeWidgets } from "./entities";

// The field readers IV's request bodies share, and the bodies of a fund or
// venture. Each other body is next to its route.

export const access: Reader<AccessInput> = (value) => parseAccessInput(value) ?? invalid("is not a valid access");

export const widgets: Reader<IVWidgetInstance[]> = (value) => sanitizeWidgets(value) ?? invalid("is not a widget list");

// As sent, since the date's time zone may matter to the caller.
export const isoDate: Reader<string> = (value) =>
  Number.isNaN(Date.parse(text(value))) ? invalid("must be an ISO date") : text(value);

// Null and "" both clear the field.
export const optionalLine =
  (maxLength?: number): Reader<string | null> =>
  (value) =>
    value === null || text(value).trim() === "" ? null : line(maxLength)(value);

const webAddress: Reader<string> = (value) => {
  const url = line()(value);
  return isHttpUrl(url) ? url : invalid("must be an http(s) address");
};
export const optionalWebAddress: Reader<string | null> = (value) =>
  optionalLine()(value) === null ? null : webAddress(value);

export const amount: Reader<string> = (value) =>
  isAmount(text(value)) ? text(value).trim() : invalid("must be a number with up to 2 decimal places");

const nonNegative: Reader<number> = (value) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : invalid("must be a non-negative number");

const metadata = nested(
  objectParser(
    {},
    {
      // Funds
      currency: (value) => line()(value).toUpperCase(),
      totalCommitted: nullable(nonNegative),
      applicationLink: optionalWebAddress,
      applicationInstructions: optionalLine(),
      // Ventures
      fundingGoal: nullable(nonNegative),
      revenueGenerating: flag,
      externalLinks: listOf(nested(objectParser({ label: line(), url: webAddress }, {}))),
    },
  ),
);

const ENTITY_FIELDS = {
  subtitleOrThesis: nullable(text),
  bodyMarkdown: text,
  stage: oneOf(IV_ENTITY_STAGES),
  affiliation: oneOf(IV_AFFILIATIONS),
  access,
  themeColor: nullable(text),
  widgets,
  metadata,
};
const title = line(140);
export const parseEntityCreate = objectParser({ title }, { ...ENTITY_FIELDS, coHostIds: listOf(uuid) });
export const parseEntityUpdate = objectParser({}, { title, ...ENTITY_FIELDS });
