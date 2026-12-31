// One field at a time, for the feeding tracker (feeding.ts) and the food library (dog-foods.ts): each field's own rule, for what a
// page sends and for what Salesforce answers.

import { isSampleId, isSfId } from "./guard";
import { oneLine } from "./labs-in";
import { isDay } from "../src/lib/handler";
import { inLimit, type Limit } from "../src/lib/feeding";

export const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
export const list = (x: unknown, max: number): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)).slice(0, max) : []);
export const three = (n: number) => Math.round(n * 1000) / 1000;
export const idOf = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);
/** A moment as Salesforce writes one. */
export const moment = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]{8,12}Z$/.test(x) && !Number.isNaN(Date.parse(x)) ? x : null);

/** undefined = that isn't a value for this field. */
export type Rule = (x: unknown) => unknown;
export const number = (l: Limit): Rule => (x) => (typeof x === "number" && inLimit(three(x), l) ? three(x) : undefined);
export const pick = (from: readonly string[]): Rule => (x) => (typeof x === "string" && from.includes(x) ? x : undefined);
export const yesNo: Rule = (x) => (typeof x === "boolean" ? x : undefined);
export const words = (max: number): Rule => (x) => (typeof x === "string" && x.length <= max ? oneLine(x, max) : undefined);
export const aDay: Rule = (x) => (isDay(x) ? x : undefined);
export const numbers = (l: Record<string, Limit>): Record<string, Rule> => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, number(v)]));

/** Salesforce's answer: a value that breaks its field's rule is left blank. */
export const lenient = <T extends object>(x: unknown, rules: Record<string, Rule>, blank: T): T =>
  ({ ...blank, ...Object.fromEntries(Object.entries(rules).map(([k, r]) => [k, r(obj(x)[k]) ?? (blank as Record<string, unknown>)[k] ?? null])) });
/** What a page sent: every field known and within its rule, or null to refuse all of it. */
export function strict<T extends object>(x: unknown, rules: Record<string, Rule>, blank: T): T | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const out = { ...blank } as Record<string, unknown>;
  for (const [k, v] of Object.entries(x)) {
    if (!Object.hasOwn(rules, k)) return null;
    const value = v === null ? null : rules[k](v);
    if (value === undefined) return null;
    out[k] = value;
  }
  return out as T;
}
