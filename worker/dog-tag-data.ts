// Salesforce for a dog's emergency page and training record (Apex class WCF_MemberDogTag, run by the member service user).
//
// The handler's own calls follow the member-side rules: the Contact comes only from the session, every answer must name that
// Contact, dogs are sealed refs. openTag and tagPhoto are for anyone holding a patch: they send only its code, the answer has
// to be about that code, and it is shaped field by field so nothing the handler didn't tick can pass.

import { isSfId } from "./guard";
import { MemberServiceOff, serviceCall } from "./member-data";
import { Refused, handlerInfo, makeRef, openDogRef, own, sampleRecord } from "./handler-data";
import { dogPhoto, mockHasPhoto } from "./dog-photo";
import { FILE_TIMEOUT_MS, pictureFrom } from "./photo-data";
import { SalesforceError } from "./salesforce";
import type { DogRecord } from "./dog-record-pdf";
import { shapeWhere } from "./training-weather";
import type { Env } from "./types";
import { ownFields, ownFits, type OwnAnswers } from "../src/lib/about-you";
import { NOTE_MAX, isDay } from "../src/lib/handler";
import type { HistoryAsk } from "../src/lib/practice";
import {
  INSURER_MAX, POLICY_MAX, TAG_CODE, TAG_LIMITS, TAG_TERMS, isPhone, isTagPart, isUseful, shownTag, type DogInsurance, type MemberTags, type ShownTag, type TagPage, type TagPart, type TagText,
} from "../src/lib/dog-tag";

const BASE = "/services/apexrest/wcfmemberdogtag/v1";
type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const list = (x: unknown, max: number): Obj[] => (Array.isArray(x) ? x.slice(0, max).map(obj) : []);
const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const day = (x: unknown): string | null => (isDay(x) ? x : null);
const time = (x: unknown): string | null => (typeof x === "string" && !Number.isNaN(Date.parse(x)) ? new Date(x).toISOString() : null);
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null);
const phone = (x: unknown): string | null => { const s = str(x, 30); return s && isPhone(s) ? s : null; };

async function call(env: Env, path: string, query: Record<string, string>, body?: Obj): Promise<Obj> {
  const res = await serviceCall(env, BASE + path, query, body && { type: "application/json", data: JSON.stringify(body) });
  if (res.status === 404) throw new SalesforceError("not_found", "not found");
  if (res.status === 400) throw new Refused(str(obj(await res.json().catch(() => null)).error, 40) ?? "rejected");
  if (!res.ok) throw new SalesforceError(res.status === 403 ? "forbidden" : "upstream", `dog tag ${res.status}`);
  return obj(await res.json());
}

// ── the handler's own ────────────────────────────────────────────────────────

const textOf = (r: Obj): TagText => ({
  care: str(r.care, TAG_LIMITS.care), health: str(r.health, TAG_LIMITS.health), kinName: str(r.kinName, TAG_LIMITS.kinName), kinRelation: str(r.kinRelation, TAG_LIMITS.kinRelation),
  kinPhone: phone(r.kinPhone), vetName: str(r.vetName, TAG_LIMITS.vetName), vetPhone: phone(r.vetPhone),
});
/** Answers to questions the app knows, each in its own shape. Anything else is dropped. */
const ownOf = (x: unknown): OwnAnswers => {
  const out: OwnAnswers = {};
  for (const [k, f] of ownFields) { const v = f.kind === "phone" ? phone(obj(x)[k]) : str(obj(x)[k], f.max); if (v && ownFits(f, v)) out[k] = v; }
  return out;
};
const insuranceOf = (r: Obj): DogInsurance => ({ insurer: str(r.insurer, INSURER_MAX), policy: str(r.policy, POLICY_MAX), phone: phone(r.insurerPhone), ends: day(r.policyEnds) });

/**
 * The handler's dogs, as their own pages show them (their refs are what the browser sends back). Salesforce sends them with
 * every answer here. They used to be asked for a second time, and when that failed after a change was saved, the handler was
 * told a page didn't go up, or didn't come down, when it did. Only sample data still gets them from the handler's own list.
 */
async function theirDogs(env: Env, contactId: string, raw: Obj, mock: boolean): Promise<{ id: string | undefined; ref: string; name: string; photo: boolean }[]> {
  const out: { id: string | undefined; ref: string; name: string; photo: boolean }[] = [];
  if (mock) {
    for (const d of (await handlerInfo(env, contactId, true)).dogs) out.push({ ...d, id: (await openDogRef(env, contactId, d.ref))?.id });
    return out;
  }
  for (const d of list(raw.dogs, 10)) {
    const name = str(d.name, 80);
    if (typeof d.id === "string" && isSfId(d.id) && name) out.push({ id: d.id, ref: await makeRef(env, { p: "dog", c: contactId, i: d.id }), name, photo: d.photo === true });
  }
  return out;
}

/** Salesforce's list, with the dogs the handler's own pages show. */
async function shape(env: Env, contactId: string, raw: Obj, mock: boolean): Promise<MemberTags> {
  const dogs: MemberTags["dogs"] = [];
  for (const d of await theirDogs(env, contactId, raw, mock)) {
    const id = d.id;
    const r = list(raw.pages, 20).find((p) => p.dogId === id);
    const page: TagPage | null = r ? {
      ...textOf(r), own: ownOf(r.own), up: r.up === true, code: typeof r.code === "string" && TAG_CODE.test(r.code) ? r.code : null, madeOn: time(r.madeOn),
      shows: (Array.isArray(r.shows) ? r.shows : []).filter(isTagPart), agreed: str(r.agreed, 20), times: Math.floor(num(r.times) ?? 0), last: time(r.last),
    } : null;
    dogs.push({ ref: d.ref, name: d.name, photo: d.photo, page, insurance: r ? insuranceOf(r) : null });
  }
  return { fullName: str(raw.fullName, 121), dogs };
}

export const myTags = async (env: Env, contactId: string, mock: boolean): Promise<MemberTags> =>
  shape(env, contactId, mock ? mockMe(contactId) : own(await call(env, "/me", { contact: contactId }), contactId), mock);

export type TagChange =
  | { what: "save"; shows: TagPart[]; text: TagText & { own: OwnAnswers } }
  | { what: "start"; terms: string }
  | { what: "stop" } | { what: "lost" }
  | { what: "insurance"; insurance: DogInsurance };

export async function changeTag(env: Env, contactId: string, dogId: string, ch: TagChange, mock: boolean): Promise<MemberTags> {
  if (mock) return shape(env, contactId, mockChange(contactId, dogId, ch), true);
  const more = ch.what === "save" ? { shows: ch.shows, ...ch.text } : ch.what === "start" ? { terms: ch.terms } : ch.what === "insurance" ? { ...ch.insurance } : {};
  return shape(env, contactId, own(await call(env, `/${ch.what}`, {}, { contact: contactId, dog: dogId, ...more }), contactId), false);
}

/** Everything on record about this dog's training, for the PDF. ask: the training history's days, and whether the handler wants their notes in it. */
export async function dogRecord(env: Env, contactId: string, dogId: string, mock: boolean, ask?: HistoryAsk): Promise<DogRecord> {
  const r = mock ? { ...sampleRecord(contactId), ...mockInsurance(contactId) } : own(await call(env, "/record", { contact: contactId, dog: dogId, ...(ask && { from: ask.from, to: ask.to, ...(ask.notes && { notes: "1" }) }) }), contactId);
  if (!mock && r.dogId !== dogId) throw new SalesforceError("upstream", "answer was for a different dog");
  return {
    handler: str(r.handler, 120) ?? "Handler", dogName: str(r.dogName, 80) ?? "Service dog", breed: str(r.breed, 80), sex: str(r.sex, 20), born: day(r.born), microchip: str(r.microchip, 50),
    programId: str(r.programId, 80), placedOn: day(r.placedOn), insurance: insuranceOf(r),
    passed: list(r.passed, 100).map((e) => ({ kind: str(e.kind, 80), test: str(e.test, 120), passedOn: day(e.passedOn), until: day(e.until) })),
    training: list(r.training, 200).map((t) => ({ kind: str(t.kind, 80), earned: str(t.earned, 255), earnedOn: day(t.earnedOn), until: day(t.until), startedOn: day(t.startedOn), endedOn: day(t.endedOn), hours: num(t.hours) })),
    modules: list(r.modules, 20).flatMap((m) => { const n = num(m.n), title = str(m.title, 200); return n === null || !title ? [] : [{ n, title, passedOn: day(m.passedOn), signedOn: day(m.signedOn) }]; }),
    papers: list(r.papers, 100).flatMap((p) => { const kind = str(p.kind, 40); return kind ? [{ kind, what: str(p.what, 80), dated: day(p.dated), due: day(p.due) }] : []; }),
    sessions: list(r.sessions, 2000).flatMap((s) => {
      const on = day(s.day), minutes = num(s.minutes);
      if (ask && on && (on < ask.from || on > ask.to)) return [];
      return on && minutes ? [{ day: on, minutes, note: ask?.notes ? str(s.note, NOTE_MAX) : null, where: ask ? shapeWhere(s.where) : null, loggedAt: ask ? time(s.loggedAt) : null, skills: (Array.isArray(s.skills) ? s.skills : []).filter((k): k is string => typeof k === "string").slice(0, 12).map((k) => k.slice(0, 60)) }] : [];
    }),
    more: r.more === true,
    levels: list(r.levels, 100).flatMap((l) => { const skill = str(l.skill, 60), percent = num(l.percent); return skill && percent !== null && percent <= 100 ? [{ skill, percent, setOn: day(l.setOn) }] : []; }),
  };
}

// ── whoever scans the patch ──────────────────────────────────────────────────

/** What this code opens, or null: never made, retired, down, or the dog is no longer placed with that handler. */
export async function openTag(env: Env, code: string, mock: boolean): Promise<ShownTag | null> {
  let r: Obj;
  try {
    r = mock ? mockOpen(code, true) : await call(env, "/open", {}, { code });
  } catch (e) {
    if (e instanceof SalesforceError && e.code === "not_found") return null;
    throw e;
  }
  if (r.code !== code) throw new SalesforceError("upstream", "answer was for a different patch");
  const kinPhone = phone(r.kinPhone), vetName = str(r.vetName, TAG_LIMITS.vetName), vetPhone = phone(r.vetPhone);
  return {
    dogName: str(r.dogName, 80), photo: r.photo === true, care: str(r.care, TAG_LIMITS.care), health: str(r.health, TAG_LIMITS.health),
    kin: kinPhone ? { name: str(r.kinName, TAG_LIMITS.kinName), relation: str(r.kinRelation, TAG_LIMITS.kinRelation), phone: kinPhone } : null,
    vet: vetName || vetPhone ? { name: vetName, phone: vetPhone } : null, person: str(r.person, 121), own: ownOf(r.own),
  };
}

export async function tagPhoto(env: Env, code: string, mock: boolean): Promise<Uint8Array | null> {
  if (mock) {
    const [who, p] = mockFind(code);
    return mockOpen(code, false).photo === true ? dogPhoto(env, who, String(p.dogId), true) : null;
  }
  return pictureFrom(await serviceCall(env, `${BASE}/photo`, {}, { type: "application/json", data: JSON.stringify({ code }) }, FILE_TIMEOUT_MS), code);
}

export { MemberServiceOff };

// ── sample data (localhost with DEV_MOCK=1 only) ─────────────────────────────

const SAMPLE_NAME = "Alex Example";
const mockPages = new Map<string, Obj[]>();
/** A page ready to look at, but down: the first press is the handler's, here too. */
const mockRows = (contactId: string): Obj[] => {
  const dog = sampleRecord(contactId);
  if (!mockPages.has(contactId)) mockPages.set(contactId, typeof dog.dogId !== "string" ? [] : [{
    dogId: dog.dogId, code: null, madeOn: null, up: false, shows: ["name", "care", "kin"], agreed: null, times: 0, last: null,
    care: "Ranger is friendly and works for me. Keep his leash on and keep him with me if you can. If I go to a hospital, call Sam, who will come and get him.",
    health: "Allergic to chicken. One heartworm tablet on the 1st of each month.", kinName: "Sam Example", kinRelation: "Brother", kinPhone: "(555) 010-0101",
    own: { born: "1986", blood: "O positive", allergyWhat: "Penicillin: hives and swelling.", medsThinner: "None", medsList: "Sample medicine, 500 mg, twice a day", seizureLooks: "I stare and stop answering for about a minute.",
      seizureHelp: "Move things away from me and stay with me. Ranger will lie next to me: let him.", seizureCall: "It lasts longer than 5 minutes, or a second one starts.", hearingHow: "I hear better on my right side. Face me when you talk." },
    vetName: "Sample Animal Hospital", vetPhone: "(555) 010-0102", insurer: "Sample Mutual", policy: "UMB-000123", insurerPhone: "(555) 010-0103", policyEnds: null,
  }]);
  return mockPages.get(contactId)!;
};
const mockMe = (contactId: string): Obj => ({ contactId, fullName: SAMPLE_NAME, pages: mockRows(contactId) });
const mockInsurance = (contactId: string): Obj => { const { insurer, policy, insurerPhone, policyEnds } = mockRows(contactId)[0] ?? {}; return { insurer, policy, insurerPhone, policyEnds }; };
const mockShown = (p: Obj) => shownTag((p.shows as TagPart[]), { ...textOf(p), own: ownOf(p.own) }, { name: String(sampleRecord("").dogName), photo: true }, SAMPLE_NAME);

function mockChange(contactId: string, dogId: string, ch: TagChange): Obj {
  const p = mockRows(contactId).find((x) => x.dogId === dogId);
  if (!p) throw new Refused("not_your_dog");
  if (ch.what === "save") {
    const next = { ...p, shows: ch.shows, ...ch.text };
    if (p.up && !isUseful(mockShown(next))) throw new Refused("nothing_shown");
    Object.assign(p, next);
  } else if (ch.what === "start") {
    if (!isUseful(mockShown(p))) throw new Refused("nothing_shown");
    Object.assign(p, { up: true, code: p.code ?? mockCode(), madeOn: p.madeOn ?? new Date().toISOString(), agreed: TAG_TERMS.version });
  } else if (ch.what === "insurance") {
    Object.assign(p, { insurer: ch.insurance.insurer, policy: ch.insurance.policy, insurerPhone: ch.insurance.phone, policyEnds: ch.insurance.ends });
  } else {
    Object.assign(p, { up: false, ...(ch.what === "lost" ? { code: mockCode(), madeOn: new Date().toISOString(), times: 0, last: null } : {}) });
  }
  return mockMe(contactId);
}
const mockCode = (): string => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => "23456789abcdefghjkmnopqrstuvwxyz"[b % 32]).join("");
function mockFind(code: string): [string, Obj] {
  for (const [who, ps] of mockPages) for (const p of ps) if (p.code === code && p.up) return [who, p];
  throw new SalesforceError("not_found", "not found");
}
function mockOpen(code: string, count: boolean): Obj {
  const [, p] = mockFind(code), s = mockShown(p);
  if (count) Object.assign(p, { times: Number(p.times) + 1, last: new Date().toISOString() });
  return { code, dogName: s.dogName, photo: s.photo && mockHasPhoto(String(p.dogId)), care: s.care, health: s.health, kinName: s.kin?.name, kinRelation: s.kin?.relation, kinPhone: s.kin?.phone,
    vetName: s.vet?.name, vetPhone: s.vet?.phone, person: s.person, own: s.own };
}
