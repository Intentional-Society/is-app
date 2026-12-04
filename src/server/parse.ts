// Shape checks shared by the JSON-body parsers. A parser returns the parsed
// value or `{ error }`, which the API answers as a 400.
export type Parsed<T> = T | { error: string };

export const NOT_AN_OBJECT = { error: "body must be a JSON object" };

// The body as a plain object, or null for anything else (arrays included).
export const asObject = (body: unknown): Record<string, unknown> | null =>
  body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;

export const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";

// A parser for a body that carries one required field.
export const fieldParser =
  <K extends string, V>(key: K, isValid: (v: unknown) => v is V, rule: string) =>
  (body: unknown): Parsed<Record<K, V>> => {
    const obj = asObject(body);
    if (!obj) return NOT_AN_OBJECT;
    return isValid(obj[key]) ? ({ [key]: obj[key] } as Record<K, V>) : { error: `${key} ${rule}` };
  };
