// Sample library of dog foods (localhost with DEV_MOCK=1 only). Every product, maker and number is invented. It keeps to the rules of
// the Apex class WCF_DogFoods: a changed label is a new version, and nobody saves over someone else's change.

import type { FoodChange } from "./dog-foods";
import { SampleDogNo } from "./dogs-sample";
import { etToday } from "./handler-data";
import { plusDays } from "../src/lib/dog-health";
import { BLANK_LABEL, RAW_KINDS, type FoodLabel, type FoodStatus } from "../src/lib/dog-foods";

type Raw = Record<string, unknown>;
interface Kept { id: string; ref: string; version: number; status: FoodStatus; label: FoodLabel; steps: Raw[] }
let kept: Kept[] | null = null;
export function resetSampleFoods(): void { kept = null; }

function foods(): Kept[] {
  if (kept) return kept;
  const today = etToday(), at = (n: number) => `${plusDays(today, -n)}T15:20:00.000Z`;
  const food = (n: number, status: FoodStatus, version: number, days: number, l: Partial<FoodLabel>): Kept => {
    const label = { ...BLANK_LABEL, source: "Sample label, front and back of the bag", checkedOn: plusDays(today, -days), ...l };
    return { id: `a0YSAMPLE${String(n).padStart(6, "0")}`, ref: `FOOD-${String(n).padStart(5, "0")}`, version, status, label, steps: [{ at: at(days), by: "Sample Trainer", version, status, kcalKg: label.kcalKg }, ...(version > 1 ? [{ at: at(days + 200), by: "Sample Trainer", version: 1, status: "Approved", kcalKg: 3600 }] : [])] };
  };
  return (kept = [
    food(1, "Approved", 2, 12, { product: "Working Dog", brand: "Sample Kitchen", sku: "SK-30", kcalKg: 3650, pack: 30, unit: "lb wt", storage: "Cool and dry, in its own bag", openDays: 42 }),
    food(2, "Approved", 1, 40, { product: "Growing Pup", brand: "Sample Kitchen", claim: "Puppies", kcalKg: 3900, pack: 15, unit: "lb wt", openDays: 42 }),
    food(3, "Approved", 1, 40, { product: "Turkey Bites", brand: "Trailhead Sample", kind: "Treat", claim: "Not complete", kcalKg: 3200, pack: 454, unit: "g", openDays: 30 }),
    food(4, "Recalled", 1, 3, { product: "Chicken Dinner", brand: "Fieldside Sample", kind: "Canned", claim: "All life stages", kcalKg: 1100, pack: 370, unit: "g", openDays: 3 }),
    food(5, "Not checked", 1, 5, { product: "Beef Roll", brand: "Trailhead Sample", kind: "Cooked", claim: "All life stages, but not large-breed puppies", pack: 2, unit: "lb wt", storage: "Refrigerated", openDays: 7, source: null, checkedOn: null }),
    food(6, "Not checked", 1, 5, { product: "Barn Patties", brand: "Old Barn Sample", kind: "Raw", claim: "All life stages", kcalKg: 1900, source: null, checkedOn: null }),
  ]);
}
const told = (f: Kept): Raw => ({ ...f.label, ref: f.ref, version: f.version, status: f.status });
export const sampleFoods = (): Raw => ({ mayChange: true, foods: [...foods()].sort((a, b) => a.label.product.localeCompare(b.label.product)).map((f) => ({ ...told(f), id: f.id, steps: f.steps })) });
/** What a plan can pick from, and any other food it names. */
export const sampleFoodsToPick = (named: string[]): Raw[] => foods().filter((f) => f.status === "Approved" || named.includes(f.ref)).map(told);
export const sampleFoodStatus = (ref: string): FoodStatus | null => foods().find((f) => f.ref === ref)?.status ?? null;

/** One food, added or changed, as WCF_DogFoods does it. */
export function sampleFoodChange(b: FoodChange, by: string): Raw {
  const all = foods(), f = all.find((x) => x.ref === b.ref), n = all.length + 1;
  if (b.ref && !f) throw new SampleDogNo("bad_request");
  if (f && (f.version !== b.version || f.status !== b.was)) throw new SampleDogNo("food_edited");
  if (b.status === "Approved" && (RAW_KINDS.includes(b.label.kind) || !b.label.source || !b.label.checkedOn || (b.label.kcalKg === null && b.label.kind !== "Supplement or topper"))) throw new SampleDogNo("food_not_ready");
  if (all.some((x) => x !== f && x.status !== "Retired" && b.status !== "Retired" && x.label.product === b.label.product && x.label.brand === b.label.brand && x.label.sku === b.label.sku)) throw new SampleDogNo("food_twice");
  const mark = ({ source: _s, checkedOn: _c, ...l }: FoodLabel) => JSON.stringify(l), next = f ?? { id: `a0YSAMPLE${String(n).padStart(6, "0")}`, ref: `FOOD-${String(n).padStart(5, "0")}`, version: 0, status: b.status, label: BLANK_LABEL, steps: [] };
  if (!f || mark(f.label) !== mark({ ...BLANK_LABEL, ...b.label })) next.version++;
  next.status = b.status;
  next.label = { ...BLANK_LABEL, ...b.label };
  next.steps = [{ at: new Date().toISOString(), by, version: next.version, status: b.status, kcalKg: b.label.kcalKg }, ...next.steps];
  if (!f) all.push(next);
  return sampleFoods();
}
