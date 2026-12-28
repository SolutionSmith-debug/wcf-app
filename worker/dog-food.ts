// One dog food by its barcode: POST {code} at /api/member/dog-food (dog handlers' food guide; off unless DOG_FOOD is "1") and at
// /api/dog-food (staff). The answer comes from Open Pet Food Facts (https://world.openpetfoodfacts.org), an open list anyone can edit.
//
// They get the product code from WCF's server and nothing else: never who asked, which dog, or that it was the app of a program.
// They allow 15 reads a minute from one address (read Dec 28 2026), so an answer is kept for a week in Cloudflare's cache and all of WCF
// together stops at 12. Nothing is saved anywhere else, and the activity log gets nothing, because no record is read or changed.

import { Hono } from "hono";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, requireSession } from "./guard";
import { foodOpen } from "./health-open";
import { oneLine } from "./labs-in";
import { noInput, requireMember, wait } from "./member";
import { programOnly } from "./member-me";
import { slowDown, type Limit } from "./member-store";
import type { Env, MemberVars, Vars } from "./types";
import { productCode, type DogFoodAnswer, type DogFoodFacts } from "../src/lib/dog-food";

const SITE = "https://world.openpetfoodfacts.org";
const ONE_PERSON: Limit = { free: 40, capS: 600 }, ALL: Limit = { free: 12, capS: 60 };
const WEEK_S = 7 * 86_400, DAY_S = 86_400;
const FIELDS = "code,product_name,product_name_en,brands,ingredients_text,ingredients_text_en,nutriments";

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

/** The first of these that is a percent. Pet foods and people's foods name the same number differently there. */
function percentOf(n: Record<string, unknown>, ...names: string[]): number | null {
  for (const k of names) {
    const x = n[`${k}_100g`], v = typeof x === "string" && x.trim() ? Number(x) : x;
    if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100) return Math.round(v * 100) / 100;
  }
  return null;
}
export function shapeFood(code: string, raw: unknown): DogFoodFacts | null {
  const p = obj(obj(raw).product), n = obj(p.nutriments), name = oneLine(p.product_name_en, 160) ?? oneLine(p.product_name, 160);
  if (!name) return null;
  return {
    code, name, brand: oneLine(p.brands, 120), ingredients: oneLine(p.ingredients_text_en, 4000) ?? oneLine(p.ingredients_text, 4000),
    protein: percentOf(n, "crude-protein", "proteins"), fat: percentOf(n, "crude-fat", "fat"), fiber: percentOf(n, "crude-fibre", "crude-fiber", "fiber"),
    moisture: percentOf(n, "moisture"), ash: percentOf(n, "crude-ash", "ash"), url: `${SITE}/product/${code}`,
  };
}

class Busy extends Error {}
async function lookUp(env: Env, code: string): Promise<DogFoodAnswer> {
  const key = new Request(`https://dog-food.invalid/${code}`), kept = await caches.default.match(key);
  if (kept) return { food: shapeFood(code, await kept.json()) };
  if (await slowDown(env, "dog-food-all", String(Math.floor(Date.now() / 60_000)), ALL)) throw new Busy();
  const res = await fetch(`${SITE}/api/v2/product/${code}.json?fields=${FIELDS}`, { headers: { Accept: "application/json", "User-Agent": "DogFoodLookup/1.0" }, signal: AbortSignal.timeout(8000) });
  if (res.status === 429) throw new Busy();
  if (!res.ok && res.status !== 404) throw new Error(`http_${res.status}`);
  const raw = res.ok ? await res.json() : {}, food = shapeFood(code, raw);
  // Kept as they sent it, cut down to what is read here, so the same checks run on it again.
  await caches.default.put(key, Response.json(food ? { product: obj(obj(raw).product) } : {}, { headers: { "Cache-Control": `max-age=${food ? WEEK_S : DAY_S}` } }));
  return { food };
}

/** An invented food for sample data. Any other code is "not found". */
const SAMPLE_CODE = "012345678905";
const sample = (code: string): DogFoodAnswer => ({
  food: code !== SAMPLE_CODE ? null : { code, name: "Sample Adult Dog Food", brand: "Sample Brand", ingredients: "Chicken, brown rice, barley, chicken fat, dried beet pulp, fish oil, salt, vitamins and minerals.", protein: 26, fat: 16, fiber: 4, moisture: 10, ash: null, url: `${SITE}/product/${code}` },
});

/** The code someone sent, alone and real, or null. */
const codeIn = (b: Record<string, unknown> | null): string | null => (b && Object.keys(b).length === 1 && typeof b.code === "string" && b.code.length <= 20 ? productCode(b.code) : null);
async function answer(env: Env, url: string, code: string): Promise<Response> {
  try {
    return Response.json(useMock(env, url) ? sample(code) : await lookUp(env, code), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof Busy) return Response.json({ error: "food_busy" }, { status: 503 });
    console.error("dog_food_failed", e instanceof Error ? e.message.slice(0, 60) : "error");
    return Response.json({ error: "food_unavailable" }, { status: 502 });
  }
}

export const memberFood = new Hono<{ Bindings: Env; Variables: MemberVars }>();
memberFood.post("/", requireMember, requireAppWrite, noInput, programOnly, async (c) => {
  if (!foodOpen(c.env, c.req.url)) return c.json({ error: "not_connected" }, 503);
  const code = codeIn(await jsonObject(c));
  if (!code) return c.json({ error: "bad_code" }, 400);
  const w = await slowDown(c.env, "dog-food", c.get("member").memberId, ONE_PERSON);
  return w ? wait(c, w) : answer(c.env, c.req.url, code);
});

export const staffFood = new Hono<{ Bindings: Env; Variables: Vars }>();
staffFood.post("/", requireSession, requireAppWrite, async (c) => {
  const code = codeIn(await jsonObject(c));
  if (!code) return c.json({ error: "bad_code" }, 400);
  if (await slowDown(c.env, "dog-food-staff", c.get("session").sfUserId, ONE_PERSON)) return c.json({ error: "food_busy" }, 503);
  return answer(c.env, c.req.url, code);
});
