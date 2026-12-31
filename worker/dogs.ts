// Staff: every dog, one dog's page and its family. /api/dogs/*.
//   GET  /                        the list, who has each dog now, its litter and parents, and the days of each female's heats
//   GET  /labs                    every lab paper with its lines typed in, newest first
//   GET  /handbook, /handbook/<pdf|xlsx>   WCF's nutrition handbook and its files (dog-handbook.ts)
//   GET  /:id                     one dog: facts, handlers, heats, papers with lab results, family, DNA
//   GET  /:id/training            its evaluations, training, commands and training log (dog-training.ts)
//   GET  /:id/feeding             its feeding tracker: WCF's own, and what each handler kept (feeding.ts)
//   POST /:id/feeding/<plan|day|day/remove|entry|entry/remove|done|supplies>   WCF's own only, never a handler's
//   POST /:id/feeding/review      what WCF says about a handler's plan, or its own: never about one's own dog
//   GET  /:id/feeding/record/<file>   WCF's own plan and log as a PDF, never a handler's
//   GET  /feedings                where each placed dog's feeding plan stands
//   GET  /foods, POST /foods      the library of dog foods (dog-foods.ts)
//   POST /:id/heat                {on, signs, note}   a heat staff saw or were told about
//   POST /:id/parents             {sire, dam}         the parents of the dog's whole litter (null = not known)
//   POST /:id/dna                 what its DNA report says (the whole report each time)
//   POST /:id/dna/remove          taken off for good
//   POST /heat/:heatId/seen       it leaves Everything waiting
//   POST /heat/:heatId/remove     any of them, also one a handler marked by mistake
//
// Runs as the signed-in staff user through the Apex class WCF_AppDogs, so their permission sets decide what they see and
// whether they may change anything. A dog is named by its Salesforce Id in the address, like a person's page. The activity
// log gets the step and the record: never a sign, a note, a result, a breed or a name. AI agents have no tool for any of this.

import { Hono } from "hono";
import { useMock } from "./data";
import { heatFrom, signsIn } from "./dog-health";
import { handbookDownload, mockHandbook, mockHandbookFile, shapeHandbook } from "./dog-handbook";
import { mockDogTraining, shapeDogTraining } from "./dog-training";
import { mockDog, mockDogChange, mockDogLabs, mockDogs, SampleDogNo } from "./dogs-sample";
import { foodFrom, foodProblem, shapeFoods } from "./dog-foods";
import { sampleFoodChange, sampleFoods } from "./dog-foods-sample";
import { CHANGE_FIELDS, REVIEW_FIELDS, changeName, feedingChange, pdf, reviewFrom, shapeFeedings, shapeStaffFeeding } from "./feeding";
import { feedingPdf } from "./feeding-pdf";
import { sampleFeedings, sampleStaffFeeding } from "./feeding-sample";
import { handleSfError, isSampleId, isSfId, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { etToday } from "./handler-data";
import { docUrl, sealDog } from "./handler-staff";
import { dnaFrom, dnaIn, linesIn, markersIn, oneLine } from "./labs-in";
import { SalesforceError, apex, apexFile } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import {
  HEAT_NOTE_MAX, isDogNo, type DogFacts, type DogFamily, type DogLabs, type DogList, type DogParent, type DogProfile, type Kin,
} from "../src/lib/dog-health";
import type { FamilyDna } from "../src/lib/dog-dna";
import { FEEDING_CHANGES, isFeedingNo, recordFile, recordSpan, type StaffFeeding } from "../src/lib/feeding";
import { isHandbookFile } from "../src/lib/dog-handbook";
import { DOCUMENT_CATEGORIES, DUE_FOR_MAX, NOTE_MAX, isDay } from "../src/lib/handler";

export const DOGS_BASE = "/services/apexrest/wcfappdogs/v1";

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown, max = 2000): Record<string, unknown>[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)).slice(0, max) : []);
const day = (x: unknown): string | null => (isDay(x) ? x : null);
const idOf = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);

// ── reading ──────────────────────────────────────────────────────────────────

function facts(x: unknown): DogFacts | null {
  const o = obj(x), id = idOf(o.id);
  return id ? {
    id, name: oneLine(o.name, 80) ?? "Dog", sex: o.sex === "Male" || o.sex === "Female" ? o.sex : null, status: oneLine(o.status, 60), breed: oneLine(o.breed, 80), bornOn: day(o.bornOn),
  } : null;
}

export function shapeDogs(raw: unknown): DogList {
  const o = obj(raw);
  return {
    mayChange: o.mayChange === true,
    dogs: list(o.dogs).flatMap((d) => {
      const f = facts(d);
      return f ? [{
        ...f, handlerId: idOf(d.handlerId), handlerName: oneLine(d.handlerName, 120), litter: oneLine(d.litter, 80), litterId: idOf(d.litterId), sireId: idOf(d.sireId), damId: idOf(d.damId),
        heats: f.sex === "Male" ? [] : list(d.heats, 100).flatMap((h) => (isDay(h.on) ? [{ on: h.on, seen: h.seen === true }] : [])),
      }] : [];
    }),
  };
}

const KINS: Kin[] = ["littermate", "full", "half"];
function family(x: unknown): DogFamily {
  const o = obj(x), litter = obj(o.litter), litterName = oneLine(litter.name, 80);
  const parent = (p: unknown): DogParent | null => {
    const f = facts(p);
    return f && { ...f, sire: facts(obj(p).sire), dam: facts(obj(p).dam) };
  };
  return {
    litter: litterName ? { name: litterName, bornOn: day(litter.bornOn) } : null,
    sire: parent(o.sire),
    dam: parent(o.dam),
    siblings: list(o.siblings, 300).flatMap((s) => {
      const f = facts(s), kin = KINS.find((k) => k === s.kin);
      return f && kin ? [{ ...f, kin }] : [];
    }),
    puppies: list(o.puppies, 300).flatMap((p) => {
      const f = facts(p);
      return f ? [{ ...f, withId: idOf(p.withId), withName: oneLine(p.withName, 80) }] : [];
    }),
    grandpuppies: list(o.grandpuppies, 300).flatMap((p) => facts(p) ?? []),
  };
}

/** What the relatives' reports say: the parents' markers, and who else has a report. */
function familyDna(x: unknown): FamilyDna {
  const o = obj(x), markers = (m: unknown) => (Array.isArray(m) ? markersIn(m) : null);
  return { sire: markers(o.sire), dam: markers(o.dam), onFile: Array.isArray(o.onFile) ? o.onFile.slice(0, 2000).flatMap((i) => idOf(i) ?? []) : [] };
}

export function shapeDogLabs(raw: unknown): DogLabs {
  return {
    rows: list(obj(raw).rows, 500).flatMap((r) => {
      const id = idOf(r.id), dogId = idOf(r.dogId);
      return id && dogId ? [{ id, dogId, dogName: oneLine(r.dogName, 80) ?? "Dog", handlerName: oneLine(r.handlerName, 120), date: day(r.takenOn), lines: linesIn(r.tests) }] : [];
    }),
  };
}

/** One dog, without the photo ref: only a route can make that, for the person asking. */
export function shapeDog(raw: unknown, instanceUrl: string): Omit<DogProfile, "photoRef"> & { photo: boolean } {
  const o = obj(raw), f = facts(o);
  if (!f) throw new SalesforceError("upstream", "no dog in the answer");
  return {
    ...f,
    photo: o.photo === true,
    chip: oneLine(o.chip, 40),
    programId: oneLine(o.programId, 40),
    earlierNames: typeof o.earlierNames === "string" ? o.earlierNames.split(/\r?\n/).slice(0, 20).flatMap((l) => {
      const until = day(l.slice(0, 10)), name = oneLine(l.slice(11), 80);
      return until && name ? [{ name, until }] : [];
    }) : [],
    handlers: list(o.handlers, 20).flatMap((h) => {
      const personId = idOf(h.personId);
      return personId ? [{ personId, name: oneLine(h.name, 120) ?? "Handler", status: oneLine(h.status, 40), on: day(h.on), now: h.now === true }] : [];
    }),
    heats: f.sex === "Male" ? [] : list(o.heats, 100).flatMap((h) => {
      const id = idOf(h.id);
      return id && isDay(h.on) ? [{ id, on: h.on, signs: signsIn(h.signs), note: oneLine(h.note, HEAT_NOTE_MAX), seen: h.seen === true, byHandler: oneLine(h.byHandler, 120), byStaff: h.byStaff === true }] : [];
    }),
    papers: list(o.papers, 200).flatMap((p) => {
      const id = idOf(p.id);
      return id ? [{
        id, category: DOCUMENT_CATEGORIES.find((k) => k === p.category) ?? "Other", date: day(p.takenOn), dueOn: day(p.dueOn), dueFor: oneLine(p.dueFor, DUE_FOR_MAX), note: oneLine(p.note, NOTE_MAX),
        handlerName: oneLine(p.handlerName, 120), docId: typeof p.documentId === "string" && /^069(?:[A-Za-z0-9]{12}|[A-Za-z0-9]{15}|SAMPLE[0-9]{7})$/.test(p.documentId) ? p.documentId : null, fileUrl: docUrl(p.documentId, instanceUrl), tests: linesIn(p.tests),
      }] : [];
    }),
    family: family(o.family),
    dna: dnaIn(o.dna, true),
    familyDna: familyDna(o.familyDna),
    mayChange: o.mayChange === true,
  };
}

// ── routes ───────────────────────────────────────────────────────────────────

export const dogs = new Hono<{ Bindings: Env; Variables: Vars }>();
dogs.use("*", requireSession);

async function profile(c: C, raw: unknown): Promise<DogProfile> {
  const { photo, ...d } = shapeDog(raw, c.get("session").instanceUrl);
  return { ...d, photoRef: photo ? await sealDog(c, d.id) : null };
}
/** Salesforce must answer for the dog that was asked for. */
function same(a: string, b: string): void {
  if (a.slice(0, 15) !== b.slice(0, 15)) throw new SalesforceError("upstream", "answered for another record");
}
function trouble(c: C, e: unknown) {
  const no = e instanceof SampleDogNo ? e.code : e instanceof SalesforceError && e.code === "bad_request" ? e.apexCode : null;
  return isDogNo(no) || isFeedingNo(no) ? c.json({ error: no }, 400) : handleSfError(c, e);
}

dogs.get("/", async (c) => {
  try {
    return c.json(shapeDogs(useMock(c.env, c.req.url) ? mockDogs() : await apex<unknown>(c.env, c.get("session"), "GET", "/dogs", undefined, undefined, DOGS_BASE)));
  } catch (e) {
    return trouble(c, e);
  }
});

dogs.get("/labs", async (c) => {
  try {
    return c.json(shapeDogLabs(useMock(c.env, c.req.url) ? mockDogLabs() : await apex<unknown>(c.env, c.get("session"), "GET", "/labs", undefined, undefined, DOGS_BASE)));
  } catch (e) {
    return trouble(c, e);
  }
});

dogs.get("/handbook", async (c) => {
  try {
    return c.json(shapeHandbook(useMock(c.env, c.req.url) ? mockHandbook() : await apex<unknown>(c.env, c.get("session"), "GET", "/handbook", undefined, undefined, DOGS_BASE)));
  } catch (e) {
    return trouble(c, e);
  }
});

dogs.get("/handbook/:file", async (c) => {
  const f = c.req.param("file");
  if (!isHandbookFile(f)) return c.json({ error: "not_found" }, 404);
  try {
    return handbookDownload(useMock(c.env, c.req.url) ? mockHandbookFile(f) : await apexFile(c.env, c.get("session"), "GET", "/handbook/file", { file: f }, DOGS_BASE), f);
  } catch (e) {
    return trouble(c, e);
  }
});

dogs.get("/feedings", async (c) => {
  try {
    const raw = useMock(c.env, c.req.url) ? sampleFeedings((mockDogs().dogs as { id: string }[]).map((d) => sampleDog(mockDog(d.id)!))) : await apex<unknown>(c.env, c.get("session"), "GET", "/feedings", {}, undefined, DOGS_BASE);
    return c.json(shapeFeedings(raw));
  } catch (e) {
    return trouble(c, e);
  }
});
dogs.get("/foods", async (c) => {
  try {
    const { ids: _ids, ...foods } = shapeFoods(useMock(c.env, c.req.url) ? sampleFoods() : await apex<unknown>(c.env, c.get("session"), "GET", "/foods", {}, undefined, DOGS_BASE));
    return c.json(foods);
  } catch (e) {
    return trouble(c, e);
  }
});
/** One food, added or changed. The answer is the whole list. The log gets which food and that it changed, never the label. */
dogs.post("/foods", requireAppWrite, async (c) => {
  const s = c.get("session"), f = foodFrom(await jsonObject(c), etToday()), no = f && foodProblem(f);
  if (!f) return c.json({ error: "bad_details" }, 400);
  if (no) return c.json({ error: no }, 400);
  const log = (outcome: "ok" | "denied" | "error", recordId: string | null) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: f.ref ? "dog.food_changed" : "dog.food_added", recordId, outcome });
  try {
    const { ids, ...all } = shapeFoods(useMock(c.env, c.req.url) ? sampleFoodChange(f, s.displayName) : await apex<unknown>(c.env, s, "POST", "/foods", undefined, { ...f }, DOGS_BASE));
    // A new one has the highest number.
    await log("ok", ids.get(f.ref ?? [...ids.keys()].sort().at(-1) ?? "") ?? null);
    return c.json(all);
  } catch (e) {
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error", null);
    return trouble(c, e);
  }
});

dogs.get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  try {
    const mock = useMock(c.env, c.req.url);
    const raw = mock ? mockDog(id) : await apex<unknown>(c.env, c.get("session"), "GET", "/dog", { id }, undefined, DOGS_BASE);
    if (!raw) return c.json({ error: "not_found" }, 404);
    const d = await profile(c, raw);
    same(d.id, id);
    return c.json(d);
  } catch (e) {
    return trouble(c, e);
  }
});

dogs.get("/:id/training", async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  try {
    const s = c.get("session");
    let raw: unknown;
    if (useMock(c.env, c.req.url)) {
      const d = mockDog(id);
      if (!d) return c.json({ error: "not_found" }, 404);
      const [h] = d.handlers as { personId: string; name: string }[];
      raw = mockDogTraining(id, h ? { id: h.personId, name: h.name } : null);
    } else raw = await apex<unknown>(c.env, s, "GET", "/training", { id }, undefined, DOGS_BASE);
    const t = shapeDogTraining(raw, s.instanceUrl);
    same(t.dogId, id);
    return c.json(t);
  } catch (e) {
    return trouble(c, e);
  }
});

// ── the feeding tracker ──────────────────────────────────────────────────────

const sampleDog = (d: Record<string, unknown>) => {
  const [h] = d.handlers as { personId: string; name: string }[];
  return { id: String(d.id), name: String(d.name), handler: h ? { personId: h.personId, name: h.name } : null };
};
/** One dog's tracker, or a change to WCF's own. null = no such dog in the sample data. */
async function feeding(c: C, id: string, path: string, body?: Record<string, unknown>): Promise<StaffFeeding | null> {
  let raw: unknown;
  if (useMock(c.env, c.req.url)) {
    const d = mockDog(id);
    if (!d) return null;
    raw = sampleStaffFeeding(sampleDog(d), path, body ?? null, c.get("session").displayName);
  } else raw = await apex<unknown>(c.env, c.get("session"), body ? "POST" : "GET", path, body ? undefined : { id }, body, DOGS_BASE);
  const f = shapeStaffFeeding(raw);
  same(f.id, id);
  return f;
}
dogs.get("/:id/feeding", async (c) => {
  const id = c.req.param("id");
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  try {
    const f = await feeding(c, id, "/feeding");
    return f ? c.json(f) : c.json({ error: "not_found" }, 404);
  } catch (e) {
    return trouble(c, e);
  }
});
/** One change to a tracker. The answer is the tracker as it now stands. */
async function feedingSave(c: C, id: string, what: string, body: Record<string, unknown>) {
  const s = c.get("session"), log = (outcome: "ok" | "denied" | "error") => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `dog.${changeName(what)}`, recordId: id, outcome });
  try {
    const f = await feeding(c, id, `/feeding/${what}`, { dog: id, ...body });
    await log(f ? "ok" : "error");
    return f ? c.json(f) : c.json({ error: "not_found" }, 404);
  } catch (e) {
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error");
    return trouble(c, e);
  }
}
// "ask" is a handler's: WCF doesn't ask itself.
for (const what of FEEDING_CHANGES.filter((x) => x !== "ask")) dogs.post(`/:id/feeding/${what}`, requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!id || !validId(c, id) || !onlyKeys(b, CHANGE_FIELDS[what])) return c.json({ error: "bad_request" }, 400);
  const body = feedingChange(what, b, etToday());
  return body ? feedingSave(c, id, what, body) : c.json({ error: "bad_details" }, 400);
});
dogs.post("/:id/feeding/review", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!validId(c, id) || !onlyKeys(b, REVIEW_FIELDS)) return c.json({ error: "bad_request" }, 400);
  const body = reviewFrom(b, etToday(), (x) => validId(c, x));
  return body ? feedingSave(c, id, "review", { ...body }) : c.json({ error: "bad_details" }, 400);
});
/** WCF's own plan and log. A handler's is theirs to hand to a vet. */
dogs.get("/:id/feeding/record/:file", async (c) => {
  const id = c.req.param("id"), span = recordSpan(c.req.param("file")), s = c.get("session");
  if (!validId(c, id) || !span) return c.json({ error: "bad_request" }, 400);
  try {
    const f = await feeding(c, id, "/feeding");
    if (!f) return c.json({ error: "not_found" }, 404);
    const bytes = feedingPdf({ dog: f.name, keeper: "wcf", book: f.wcf, foods: f.foods }, span, etToday());
    await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "dog.feeding_record", recordId: id, outcome: "ok" });
    return pdf(bytes, recordFile(span));
  } catch (e) {
    return trouble(c, e);
  }
});

/** One change. The answer is the dog as it now stands. recordId is what the activity log names. */
async function change(c: C, action: string, path: string, recordId: string, body: Record<string, unknown>, dogId?: string) {
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error") => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action, recordId, outcome });
  try {
    const raw = useMock(c.env, c.req.url) ? mockDogChange(path, body) : await apex<unknown>(c.env, s, "POST", path, undefined, body, DOGS_BASE);
    const d = await profile(c, raw);
    if (dogId) same(d.id, dogId);
    await log("ok");
    return c.json(d);
  } catch (e) {
    await log(e instanceof SalesforceError && e.code === "forbidden" ? "denied" : "error");
    return trouble(c, e);
  }
}
const onlyKeys = (b: Record<string, unknown> | null, keys: readonly string[]): b is Record<string, unknown> => b !== null && Object.keys(b).every((k) => keys.includes(k));

dogs.post("/heat/:heatId/seen", requireAppWrite, async (c) => {
  const heat = c.req.param("heatId");
  return validId(c, heat) ? change(c, "dog.heat_seen", "/heat/seen", heat, { heat }) : c.json({ error: "bad_request" }, 400);
});
dogs.post("/heat/:heatId/remove", requireAppWrite, async (c) => {
  const heat = c.req.param("heatId");
  return validId(c, heat) ? change(c, "dog.heat_removed", "/heat/remove", heat, { heat }) : c.json({ error: "bad_request" }, 400);
});

dogs.post("/:id/heat", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!validId(c, id) || !onlyKeys(b, ["on", "signs", "note"])) return c.json({ error: "bad_request" }, 400);
  const h = heatFrom(b, etToday());
  return h ? change(c, "dog.heat_added", "/heat", id, { dog: id, ...h }, id) : c.json({ error: "bad_details" }, 400);
});

dogs.post("/:id/dna", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!validId(c, id)) return c.json({ error: "bad_request" }, 400);
  const report = dnaFrom(b, etToday());
  return report ? change(c, "dog.dna", "/dna", id, { dog: id, ...report }, id) : c.json({ error: "bad_details" }, 400);
});
dogs.post("/:id/dna/remove", requireAppWrite, async (c) => {
  const id = c.req.param("id");
  return validId(c, id) ? change(c, "dog.dna_removed", "/dna/remove", id, { dog: id }, id) : c.json({ error: "bad_request" }, 400);
});

dogs.post("/:id/parents", requireAppWrite, async (c) => {
  const id = c.req.param("id"), b = await jsonObject(c);
  if (!validId(c, id) || !onlyKeys(b, ["sire", "dam"])) return c.json({ error: "bad_request" }, 400);
  const ok = (x: unknown) => x === null || (typeof x === "string" && validId(c, x));
  if (!ok(b.sire) || !ok(b.dam)) return c.json({ error: "bad_request" }, 400);
  if (b.sire !== null && b.sire === b.dam) return c.json({ error: "same_dog" }, 400);
  return change(c, "dog.parents", "/parents", id, { dog: id, sire: b.sire, dam: b.dam }, id);
});
