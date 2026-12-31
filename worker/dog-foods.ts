// WCF's library of dog foods, for staff (/api/dogs/foods) and as the foods a feeding plan can pick from (feeding.ts). Data from the
// Apex class WCF_DogFoods, through WCF_AppDogs and WCF_MemberDogHealth:
//   GET  /api/dogs/foods    every food with its history
//   POST /api/dogs/foods    {ref, version, was, status, label}   ref null adds one; version and was are what the page showed
//
// Rules in src/lib/dog-foods.ts. A handler gets the approved foods, and one their own plan names whatever its standing: never the
// history or who changed it. The activity log gets the food's record and the step, never what the label says.

import { aDay, idOf, lenient, list, moment, number, obj, pick, strict, words, type Rule } from "./feeding-fields";
import { oneLine } from "./labs-in";
import { UNITS } from "../src/lib/feeding";
import {
  BLANK_LABEL, BRAND_MAX, CLAIMS, FOODS_MAX, FOOD_KINDS, FOOD_LIMITS, FOOD_STATUSES, PRODUCT_MAX, SKU_MAX, SOURCE_MAX, STORAGE_MAX, notReady, type DogFoods, type FoodItem, type FoodLabel, type FoodStatus, type StaffFood,
} from "../src/lib/dog-foods";

const LABEL: Record<string, Rule> = {
  product: words(PRODUCT_MAX), brand: words(BRAND_MAX), sku: words(SKU_MAX), kind: pick(FOOD_KINDS), claim: pick(CLAIMS), unit: pick(UNITS), storage: words(STORAGE_MAX), source: words(SOURCE_MAX), checkedOn: aDay,
  kcalKg: number(FOOD_LIMITS.kcalKg), pack: number(FOOD_LIMITS.pack), openDays: number(FOOD_LIMITS.openDays),
};
const REF = /^FOOD-\d{5,9}$/;
const count = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= 9999;
const status = (x: unknown): FoodStatus | null => FOOD_STATUSES.find((s) => s === x) ?? null;

export function foodsIn(raw: unknown): FoodItem[] {
  return list(raw, FOODS_MAX).flatMap((f) => {
    const label = lenient(f, LABEL, BLANK_LABEL), st = status(f.status);
    return typeof f.ref === "string" && REF.test(f.ref) && count(f.version) && st && label.product && LABEL.kind(f.kind) && LABEL.claim(f.claim) ? [{ ...label, ref: f.ref, version: f.version, status: st }] : [];
  });
}
/** ids: each food's record, for the activity log. */
export function shapeFoods(raw: unknown): DogFoods & { ids: Map<string, string> } {
  const o = obj(raw), rows = list(o.foods, FOODS_MAX), ids = new Map<string, string>();
  const foods = rows.flatMap((r): StaffFood[] => {
    const [f] = foodsIn([r]), id = idOf(r.id);
    if (!f || !id) return [];
    ids.set(f.ref, id);
    return [{ ...f, id, steps: list(r.steps, 40).flatMap((s) => {
      const at = moment(s.at), st = status(s.status);
      return at && st && count(s.version) ? [{ at, by: oneLine(s.by, 120), version: s.version, status: st, kcalKg: LABEL.kcalKg(s.kcalKg) as number | undefined ?? null }] : [];
    }) }];
  });
  return { mayChange: o.mayChange === true, foods, ids };
}

export interface FoodChange { ref: string | null; version: number | null; was: FoodStatus | null; status: FoodStatus; label: FoodLabel }
/** What a page sent, checked. null = refuse it. */
export function foodFrom(b: Record<string, unknown> | null, today: string): FoodChange | null {
  if (!b || Object.keys(b).some((k) => !["ref", "version", "was", "status", "label"].includes(k))) return null;
  const label = strict(b.label, LABEL, BLANK_LABEL), to = status(b.status), was = status(b.was);
  if (!label || !to || !label.product || !label.kind || !label.claim || (label.pack === null) !== (label.unit === null) || (label.checkedOn !== null && label.checkedOn > today)) return null;
  const old = typeof b.ref === "string" && REF.test(b.ref) && count(b.version) && was !== null;
  if (!old && (b.ref ?? b.version ?? b.was ?? null) !== null) return null;
  return { ref: old ? (b.ref as string) : null, version: old ? (b.version as number) : null, was: old ? was : null, status: to, label };
}
export const foodProblem = (f: FoodChange): string | null => (f.status === "Approved" && Object.keys(notReady(f.label)).length ? "food_not_ready" : null);
