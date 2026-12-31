// WCF's library of dog foods: one line for each exact product, with the numbers from its label. Shared by the Worker
// (worker/dog-foods.ts) and the pages. No browser or Worker globals here.
//
// The rules are those of WCF's workbook for this app (Seth, Dec 31 2026): staff type the label, a food counts once someone approved
// it, a plan copies the numbers so a later change never touches it, and raw food is never something to work an amount out from.
// Being on the list isn't an endorsement, and the pages say so. The foods are in Salesforce only: the samples are invented.

import type { Limit, Stage, Unit } from "./feeding";

export const MAIN_KINDS = ["Dry", "Canned", "Cooked", "Raw", "Freeze-dried raw"] as const;
export type MainKind = (typeof MAIN_KINDS)[number];
export const FOOD_KINDS = [...MAIN_KINDS, "Treat", "Supplement or topper"] as const;
export type FoodKind = (typeof FOOD_KINDS)[number];
export const RAW_KINDS: readonly FoodKind[] = ["Raw", "Freeze-dried raw"];
export const KIND_WORDS: Record<FoodKind, string> = {
  Dry: "Dry", Canned: "Canned", Cooked: "Cooked, or a refrigerated roll", Raw: "Raw", "Freeze-dried raw": "Freeze-dried raw", Treat: "Treat", "Supplement or topper": "Supplement or topper",
};

/** Who the label says the food is complete and balanced for. */
export const CLAIMS = ["Adult dogs", "Puppies", "All life stages", "All life stages, but not large-breed puppies", "Not complete"] as const;
export type Claim = (typeof CLAIMS)[number];
const GROWING: readonly Stage[] = ["Neonate", "Weaning", "Puppy under 4 months", "Puppy 4 months or older", "Adolescent", "Breeding or nursing"];
/** The label covers this dog's stage. null = that depends on the dog's size, or no stage is picked yet: the person says. */
export function covers(claim: Claim, stage: Stage | null): boolean | null {
  if (claim === "Not complete") return false;
  if (claim === "All life stages") return true;
  if (stage === null) return null;
  const growing = GROWING.includes(stage);
  return claim === "Adult dogs" ? !growing : claim === "Puppies" ? growing : growing ? null : true;
}

export const FOOD_STATUSES = ["Not checked", "Approved", "On hold", "Recalled", "Retired"] as const;
export type FoodStatus = (typeof FOOD_STATUSES)[number];
export const STATUS_HINT: Record<FoodStatus, string> = {
  "Not checked": "Only staff see it, until someone has checked the label.",
  Approved: "Handlers can pick it.",
  "On hold": "Nobody can pick it, and plans that use it show no amount until this changes.",
  Recalled: "Nobody can pick it, and plans that use it tell the handler not to feed it.",
  Retired: "No longer sold or used. Nobody can pick it; plans that use it stay as they are.",
};

/** What is typed from the label. */
export interface FoodLabel {
  product: string;
  brand: string | null;
  sku: string | null;
  kind: FoodKind;
  claim: Claim;
  kcalKg: number | null;
  pack: number | null;
  unit: Unit | null;
  storage: string | null;
  openDays: number | null;
  /** Where the numbers were read, and the day. */
  source: string | null;
  checkedOn: string | null;
}
export interface FoodItem extends FoodLabel { /** FOOD-00012 */ ref: string; version: number; status: FoodStatus }
export interface FoodStep { at: string; by: string | null; version: number; status: FoodStatus; kcalKg: number | null }
export interface StaffFood extends FoodItem { /** Its record. */ id: string; steps: FoodStep[] }
export interface DogFoods { mayChange: boolean; foods: StaffFood[] }

export const BLANK_LABEL: FoodLabel = { product: "", brand: null, sku: null, kind: "Dry", claim: "Adult dogs", kcalKg: null, pack: null, unit: null, storage: null, openDays: null, source: null, checkedOn: null };
export const PRODUCT_MAX = 120, BRAND_MAX = 80, SKU_MAX = 40, STORAGE_MAX = 200, SOURCE_MAX = 300, FOODS_MAX = 400;
export const FOOD_LIMITS: Record<"kcalKg" | "pack" | "openDays", Limit> = {
  kcalKg: { min: 100, max: 10_000, what: "Calories in a kilogram" }, pack: { min: 0.001, max: 1_000_000, what: "How much is in a package" }, openDays: { min: 1, max: 730, whole: true, what: "Days it keeps once opened" },
};
export const fullName = (f: Pick<FoodLabel, "product" | "brand">): string => (f.brand && !f.product.toLowerCase().startsWith(f.brand.toLowerCase()) ? `${f.brand} ${f.product}` : f.product).slice(0, PRODUCT_MAX);

/** Why a food can't be approved yet, field by field. */
export function notReady(f: FoodLabel): Partial<Record<keyof FoodLabel, string>> {
  return {
    ...(RAW_KINDS.includes(f.kind) && { kind: "Raw food can be on the list, but not approved: the app works no amounts out from it." }),
    ...(f.kcalKg === null && f.kind !== "Supplement or topper" && { kcalKg: "An approved food needs its calories in a kilogram." }),
    ...(f.source === null && { source: "Say where the label was read." }),
    ...(f.checkedOn === null && { checkedOn: "Pick the day the label was checked." }),
  };
}
/** What a handler can make a plan's main food, or a training food. */
export const forMain = (f: FoodItem): boolean => f.status === "Approved" && (MAIN_KINDS as readonly FoodKind[]).includes(f.kind) && !RAW_KINDS.includes(f.kind) && f.claim !== "Not complete" && f.kcalKg !== null;
export const forTraining = (f: FoodItem): boolean => f.status === "Approved" && !RAW_KINDS.includes(f.kind) && f.kcalKg !== null;
/** On the pages that let someone pick. */
export const LIBRARY_HINT = "Foods whose labels WCF checked. Being on the list isn\u2019t a recommendation. Always compare with your own bag: makers change their recipes.";
