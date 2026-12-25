// A dog handler's "Health and travel" page: /api/member/dog-health. Data from the Apex class WCF_MemberDogHealth, run by the
// member service user:
//   GET  /              each of their dogs: heats, and the shots, licenses, lab results and travel forms they sent
//   POST /heat          {dog, on, signs, note}   the first signs of a heat
//   POST /heat/change   {heat, on, signs, note}  one they marked, put right; staff look at it again
//   POST /heat/remove   {heat}                   one they marked, taken off for good
//   POST /tests         {paper, tests}           what a lab result they sent was tested for (the whole list each time)
//
// The rules of handler.ts hold: the Contact comes only from the session, a dog, heat or paper is named by a sealed ref made
// for this member alone, and every answer must name that same Contact and is re-shaped field by field. A heat somebody else
// marked shows its day only. Files are sent and opened through handler.ts. The activity log gets the step only: never a sign,
// a note or a result. No AI agent tool reads this.

import { Hono } from "hono";
import { useMock } from "./data";
import { Refused, SAMPLE_DOG, etToday, makeRef, mockPapers, openDogRef, openHeatRef, openUploadRef, own } from "./handler-data";
import { isSfId, jsonObject, requireAppWrite } from "./guard";
import { log, noInput, requireMember, wait } from "./member";
import { MemberServiceOff, serviceFetch } from "./member-data";
import { isSampleSupporter } from "./member-me";
import { slowDown, type Limit, type MC } from "./member-store";
import { SalesforceError } from "./salesforce";
import type { Env, MemberVars } from "./types";
import {
  HEAT_BACK_YEARS, HEAT_NOTE_MAX, HEAT_SIGNS, PAPER_KINDS, TESTS_MAX, TEST_TEXT_MAX, daysApart, isDogNo, plusDays,
  type DogTest, type MemberDogHealth, type MemberHeat, type MemberPaper,
} from "../src/lib/dog-health";
import { DUE_FOR_MAX, isDay } from "../src/lib/handler";

export const DOG_HEALTH_BASE = "/services/apexrest/wcfmemberdoghealth/v1";

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown, max: number): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)).slice(0, max) : []);
/** One line of text: control characters and runs of spaces become one space. */
export const oneLine = (x: unknown, max: number): string | null =>
  (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) || null : null);
const SAMPLE = /^a0XSAMPLE[0-9]{7}$/;
const isId = (x: unknown): x is string => typeof x === "string" && (isSfId(x) || SAMPLE.test(x));

// ── shared with the staff side (dogs.ts) ─────────────────────────────────────

export const signsIn = (x: unknown): string[] => (Array.isArray(x) ? HEAT_SIGNS.filter((s) => x.includes(s)) : []);
export const testsIn = (x: unknown): DogTest[] => list(x, TESTS_MAX).flatMap((t) => {
  const test = oneLine(t.test, TEST_TEXT_MAX);
  return test ? [{ test, result: oneLine(t.result, TEST_TEXT_MAX) }] : [];
});

/** What someone sent to mark a heat, checked: a day up to today, signs from the list, a short note. null = refuse it. */
export function heatFrom(b: Record<string, unknown>, today: string): { on: string; signs: string[]; note: string | null } | null {
  const signs = signsIn(b.signs);
  if (!isDay(b.on) || b.on > today || b.on < plusDays(today, -HEAT_BACK_YEARS * 366)) return null;
  if (!Array.isArray(b.signs) || signs.length !== b.signs.length) return null;
  if (b.note !== null && b.note !== undefined && (typeof b.note !== "string" || b.note.length > HEAT_NOTE_MAX)) return null;
  return { on: b.on, signs, note: oneLine(b.note, HEAT_NOTE_MAX) };
}

/** Another mark this close is the same heat. Salesforce has the same rule (WCF_DogHealth). */
export const SAME_HEAT_DAYS = 42;

// ── reading ──────────────────────────────────────────────────────────────────

async function shapeHealth(env: Env, contactId: string, o: Record<string, unknown>): Promise<MemberDogHealth> {
  if (o.handler !== true) return { dogs: [] };
  const heats = list(o.heats, 500), papers = list(o.papers, 500);
  const dogs: MemberDogHealth["dogs"] = [];
  for (const d of list(o.dogs, 20)) {
    if (!isId(d.id)) continue;
    const id = d.id;
    dogs.push({
      ref: await makeRef(env, { p: "dog", c: contactId, i: id }),
      name: oneLine(d.name, 80) ?? "Your dog",
      male: d.sex === "Male",
      heats: (await Promise.all(heats.filter((h) => h.dogId === id && isId(h.id) && isDay(h.on)).map(async (h): Promise<MemberHeat> => {
        const mine = h.mine === true;
        return {
          ref: await makeRef(env, { p: "ht", c: contactId, i: h.id as string }), on: h.on as string, mine,
          signs: mine ? signsIn(h.signs) : [], note: mine ? oneLine(h.note, HEAT_NOTE_MAX) : null,
        };
      }))).sort((a, b) => b.on.localeCompare(a.on)),
      papers: await Promise.all(papers.flatMap((p) => {
        const category = PAPER_KINDS.find((k) => k === p.category);
        return p.dogId === id && isId(p.id) && category ? [{ p, category, id: p.id }] : [];
      }).map(async ({ p, category, id: paper }): Promise<MemberPaper> => ({
        ref: await makeRef(env, { p: "up", c: contactId, i: paper }), category, date: isDay(p.takenOn) ? p.takenOn : null, dueOn: isDay(p.dueOn) ? p.dueOn : null,
        dueFor: oneLine(p.dueFor, DUE_FOR_MAX), fileName: oneLine(p.fileName, 120) ?? "File", tests: category === "Lab result" ? testsIn(p.tests) : [],
      }))),
    });
  }
  return { dogs };
}

async function ask(c: MC, path: string, body?: Record<string, unknown>): Promise<MemberDogHealth> {
  const contactId = c.get("member").contactId;
  if (useMock(c.env, c.req.url)) return shapeHealth(c.env, contactId, sample(contactId, path, body ?? {}));
  const res = await serviceFetch(c.env, path, body ? { base: DOG_HEALTH_BASE, body: { ...body, contact: contactId } } : { base: DOG_HEALTH_BASE, query: { contact: contactId } });
  if (res.status === 400) {
    const why = obj(await res.json().catch(() => null)).error;
    throw new Refused(typeof why === "string" ? why.slice(0, 40) : "rejected");
  }
  if (!res.ok) throw new SalesforceError(res.status === 404 ? "not_found" : res.status === 403 ? "forbidden" : "upstream", `member dog health ${res.status}`);
  return shapeHealth(c.env, contactId, own(await res.json(), contactId));
}

// ── routes ───────────────────────────────────────────────────────────────────

export const dogHealth = new Hono<{ Bindings: Env; Variables: MemberVars }>();
dogHealth.use("*", requireMember, noInput);

const LIMIT: Limit = { free: 60, capS: 600 };
/** Nothing but these keys: anything else naming a record is refused. */
const only = (b: Record<string, unknown> | null, keys: string[]): b is Record<string, unknown> => b !== null && Object.keys(b).every((k) => keys.includes(k));

function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof Refused) return c.json({ error: isDogNo(e.code) || ["not_handler", "not_your_dog", "bad_request"].includes(e.code) ? e.code : "rejected" }, 400);
  if (e instanceof SalesforceError && e.code === "not_found") return c.json({ error: "not_found" }, 404);
  console.error(`dog_health_${what}_failed`, e instanceof Error ? e.message.slice(0, 120) : "unknown");
  return c.json({ error: "salesforce_unavailable" }, 502);
}

dogHealth.get("/", async (c) => {
  try {
    return c.json(await ask(c, "/health"));
  } catch (e) {
    return trouble(c, "read", e);
  }
});

/** Send one change, count it against the slow-down, and log that it happened. */
async function change(c: MC, what: "heat" | "heat_change" | "heat_remove" | "tests", path: string, body: Record<string, unknown>) {
  const m = c.get("member");
  const wait_s = await slowDown(c.env, "dog-health", m.memberId, LIMIT);
  if (wait_s) return wait(c, wait_s);
  try {
    const d = await ask(c, path, body);
    await log(c, `handler.${what}`, m.contactId, "ok");
    return c.json(d);
  } catch (e) {
    await log(c, `handler.${what}`, m.contactId, "error");
    return trouble(c, what, e);
  }
}

dogHealth.post("/heat", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["dog", "on", "signs", "note"])) return c.json({ error: "bad_request" }, 400);
  const dog = await openDogRef(c.env, c.get("member").contactId, b.dog);
  if (!dog) return c.json({ error: "bad_dog" }, 400);
  const h = heatFrom(b, etToday());
  if (!h) return c.json({ error: "bad_details" }, 400);
  return change(c, "heat", "/heat", { dog: dog.id, ...h });
});

dogHealth.post("/heat/change", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["heat", "on", "signs", "note"])) return c.json({ error: "bad_request" }, 400);
  const heat = await openHeatRef(c.env, c.get("member").contactId, b.heat);
  if (!heat) return c.json({ error: "bad_request" }, 400);
  const h = heatFrom(b, etToday());
  return h ? change(c, "heat_change", "/heat/change", { heat: heat.id, ...h }) : c.json({ error: "bad_details" }, 400);
});

dogHealth.post("/heat/remove", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["heat"])) return c.json({ error: "bad_request" }, 400);
  const heat = await openHeatRef(c.env, c.get("member").contactId, b.heat);
  return heat ? change(c, "heat_remove", "/heat/remove", { heat: heat.id }) : c.json({ error: "bad_request" }, 400);
});

dogHealth.post("/tests", requireAppWrite, async (c) => {
  const b = await jsonObject(c);
  if (!only(b, ["paper", "tests"])) return c.json({ error: "bad_request" }, 400);
  const paper = await openUploadRef(c.env, c.get("member").contactId, b.paper);
  if (!paper) return c.json({ error: "bad_request" }, 400);
  const raw = Array.isArray(b.tests) ? (b.tests as unknown[]) : null;
  const ok = (t: unknown) => {
    const { test, result, ...more } = obj(t);
    return !Object.keys(more).length && typeof test === "string" && test.length <= TEST_TEXT_MAX && oneLine(test, TEST_TEXT_MAX) !== null
      && (result === null || (typeof result === "string" && result.length <= TEST_TEXT_MAX));
  };
  if (!raw || raw.length > TESTS_MAX || !raw.every(ok)) return c.json({ error: "bad_details" }, 400);
  return change(c, "tests", "/tests", { upload: paper.id, tests: testsIn(raw) });
});

// ── sample data, localhost only ──────────────────────────────────────────────

interface SampleHeat { id: string; dogId: string; on: string; mine: boolean; signs: string[]; note: string | null }
const sampleHeats = new Map<string, SampleHeat[]>();
const sampleTests = new Map<string, DogTest[]>();
let seq = 9200;
function sample(contactId: string, path: string, b: Record<string, unknown>): Record<string, unknown> {
  if (isSampleSupporter(contactId)) return { contactId, handler: false, dogs: [], heats: [], papers: [] };
  const today = etToday();
  let heats = sampleHeats.get(contactId);
  if (!heats) {
    heats = [
      { id: "a0XSAMPLE0009110", dogId: SAMPLE_DOG.id, on: plusDays(today, -188), mine: true, signs: ["Bleeding", "Swelling"], note: null },
      { id: "a0XSAMPLE0009111", dogId: SAMPLE_DOG.id, on: plusDays(today, -386), mine: false, signs: [], note: null },
    ];
    sampleHeats.set(contactId, heats);
  }
  if (path === "/heat") {
    const on = String(b.on);
    if (heats.some((h) => Math.abs(daysApart(h.on, on)) < SAME_HEAT_DAYS)) throw new Refused("already_marked");
    heats.push({ id: `a0XSAMPLE${String(seq++).padStart(7, "0")}`, dogId: String(b.dog), on, mine: true, signs: signsIn(b.signs), note: b.note as string | null });
  }
  if (path === "/heat/change" || path === "/heat/remove") {
    const h = heats.find((x) => x.id === b.heat && x.mine);
    if (!h) throw new SalesforceError("not_found", "not found");
    if (path === "/heat/remove") heats.splice(heats.indexOf(h), 1);
    else if (heats.some((x) => x !== h && Math.abs(daysApart(x.on, String(b.on))) < SAME_HEAT_DAYS)) throw new Refused("already_marked");
    else Object.assign(h, { on: String(b.on), signs: signsIn(b.signs), note: b.note as string | null });
  }
  const papers = mockPapers(contactId);
  if (path === "/tests") {
    if (!papers.some((p) => p.id === b.upload && p.category === "Lab result")) throw new Refused("bad_request");
    sampleTests.set(String(b.upload), testsIn(b.tests));
  }
  const invented: DogTest[] = [{ test: "Heartworm", result: "Negative" }, { test: "Lyme disease", result: "Negative" }];
  return {
    contactId, handler: true, dogs: [{ ...SAMPLE_DOG, sex: "Female" }], heats,
    papers: papers.map((p) => ({ ...p, tests: sampleTests.get(p.id) ?? (p.id === "a0XSAMPLE0000105" ? invented : []) })),
  };
}
