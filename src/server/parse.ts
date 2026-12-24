import { isOneOf, isUuid } from "@/lib/guards";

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

// Reads one field: returns the value to use, or calls `invalid`.
export type Reader<T> = (value: unknown) => T;

class InvalidField extends Error {}
// Rejects the field a Reader is reading. `rule` follows the field's name, as in
// "must be a string".
export const invalid = (rule: string): never => {
  throw new InvalidField(rule);
};

// A Reader that takes the values a guard accepts.
export const valid =
  <T>(isValid: (value: unknown) => value is T, rule: string): Reader<T> =>
  (value) =>
    isValid(value) ? value : invalid(rule);

export const text: Reader<string> = valid((v) => typeof v === "string", "must be a string");
export const flag: Reader<boolean> = valid(isBoolean, "must be a boolean");
export const uuid: Reader<string> = valid(isUuid, "must be a UUID");
export const oneOf = <const T extends string>(allowed: readonly T[]): Reader<T> =>
  valid((v): v is T => isOneOf(allowed, v), `must be one of ${allowed.join(", ")}`);
// Trimmed, and not empty.
export const line =
  (maxLength = Number.POSITIVE_INFINITY): Reader<string> =>
  (value) => {
    const trimmed = text(value).trim();
    if (!trimmed) return invalid("must not be empty");
    return trimmed.length <= maxLength ? trimmed : invalid(`must be ${maxLength} characters or fewer`);
  };
export const nullable =
  <T>(read: Reader<T>): Reader<T | null> =>
  (value) =>
    value === null ? null : read(value);
export const listOf =
  <T>(read: Reader<T>): Reader<T[]> =>
  (value) =>
    Array.isArray(value) ? value.map(read) : invalid("must be a list");

type Readers = Record<string, Reader<unknown>>;
type Values<R extends Readers> = { [K in keyof R]: ReturnType<R[K]> };

// A parser for a JSON object: `required` fields must be there, `optional` ones
// may be left out, and any others are dropped.
export const objectParser =
  <R extends Readers, O extends Readers>(required: R, optional: O) =>
  (body: unknown): Parsed<Values<R> & Partial<Values<O>>> => {
    const obj = asObject(body);
    if (!obj) return NOT_AN_OBJECT;
    const values: Record<string, unknown> = {};
    for (const [key, read] of Object.entries({ ...optional, ...required })) {
      if (obj[key] === undefined && !(key in required)) continue;
      try {
        values[key] = read(obj[key]);
      } catch (err) {
        if (err instanceof InvalidField) return { error: `${key} ${err.message}` };
        throw err;
      }
    }
    return values as Values<R> & Partial<Values<O>>;
  };

// An object inside another, read by its own parser.
export const nested =
  <T extends object>(parse: (value: unknown) => Parsed<T>): Reader<T> =>
  (value) => {
    const parsed = parse(value);
    return "error" in parsed ? invalid(`is invalid: ${parsed.error}`) : (parsed as T);
  };
