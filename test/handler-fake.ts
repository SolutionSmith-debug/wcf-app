// A stand-in for the Apex class WCF_MemberHandler, keyed by Contact, so tests can show the Worker
// asks only for the signed-in member's own things and refuses answers about anyone else.
import { expect } from "vitest";
import { call } from "./helpers";
import { APP, Browser, CONTACT_A, CONTACT_B, GOOD_PHOTO, GOOD_PW, json, outside } from "./member-helpers";
import { createInvite } from "../worker/member-store";
import type { Env } from "../worker/types";

export const SF = "https://example--sandbox.sandbox.my.salesforce.com";

export const DOG_A = "a0XWK0000000DOGAAA";
export const DOG_B = "a0XWK0000000DOGBBB";
export const CONTACT_C = "003WK0000000CCCCCC";
const BASE = "/services/apexrest/wcfmemberhandler/v1/";

export interface FakeUpload {
  id: string; contact: string; kind: string; dogId: string; category: string | null; takenOn: string | null; amount: number | null;
  vendor: string | null; note: string | null; fileName: string; fileType: string; fileSize: number; storageKey: string | null;
  createdDate: string; seen: boolean; file: Uint8Array | null; autofilled: boolean; changed: boolean; dueOn: string | null; dueFor: string | null;
}

export interface FakeSession { id: string; contact: string; dogId: string; date: string; minutes: number; skills: string[]; note: string | null; where?: unknown; createdDate: string }
export interface FakeLevel { contact: string; dogId: string; skill: string; percent: number; on: string }
export const SKILLS = ["Focus and name", "Sit", "Down", "Recall", "Heel", "Settle", "Other"];

export interface FakeHeat { id: string; contact: string; dogId: string; on: string; signs: string[]; note: string | null; seen: boolean }
const HEALTH = "/services/apexrest/wcfmemberdoghealth/v1/";

/** WCF's nutrition handbook as Salesforce gives it: invented text in the lesson format. */
export const HANDBOOK = JSON.stringify({ v: 1, steps: [{ title: "Sample part", notes: [{ k: "p", t: "Sample text." }, { k: "leak", t: "leak" }], staffNote: "leak" }] });
export const HANDBOOK_TYPES = { pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };

/** One feeding tracker: contact and dog, its plans and days as they were sent, and what is bought. */
export interface FakeFeeding { contact: string; dogId: string; plans: Record<string, unknown>[]; days: Record<string, unknown>[]; supplies: unknown; asked?: string }

export const fake = {
  feeding: [] as FakeFeeding[],
  heats: [] as FakeHeat[],
  tests: {} as Record<string, unknown>,
  /** When set, a change to a heat or lab result is refused with this. */
  healthNo: null as string | null,
  dogs: {} as Record<string, { id: string; name: string }[]>,
  uploads: [] as FakeUpload[],
  sessions: [] as FakeSession[],
  levels: [] as FakeLevel[],
  commands: [] as Record<string, unknown>[],
  lessons: {} as Record<string, string>,
  /** Each dog's photo, by the dog's Id. */
  photos: {} as Record<string, Uint8Array>,
  /** The address Salesforce holds for each Contact (for the daily reminder list). */
  emails: {} as Record<string, string>,
  /** When set, the reminder list answers for this day instead of the one asked. */
  dueDayLie: null as string | null,
  /** When set, every answer names this Contact instead of the one asked about. */
  lie: null as string | null,
  /** When set, the file answer's X-WCF-Contact says this. */
  fileLie: null as string | null,
  /** More receipts than one answer holds. */
  moreExpenses: false,
  seq: 0,
  asked: [] as string[],
  /** How many saves lose their answer: the record is made, and the app is told nothing useful. */
  lost: 0,
  /** The record each save key made, like Save_Key__c. */
  keys: {} as Record<string, unknown>,
};

export function resetFake(): void {
  fake.dogs = { [CONTACT_A]: [{ id: DOG_A, name: "Ranger" }], [CONTACT_B]: [{ id: DOG_B, name: "Scout" }], [CONTACT_C]: [] };
  fake.feeding = [];
  fake.heats = [];
  fake.tests = {};
  fake.healthNo = null;
  fake.uploads = [];
  fake.sessions = [];
  fake.levels = [];
  fake.commands = [];
  fake.lessons = {};
  fake.photos = {};
  fake.emails = {};
  fake.dueDayLie = null;
  fake.lie = null;
  fake.fileLie = null;
  fake.moreExpenses = false;
  fake.seq = 0;
  fake.asked = [];
  fake.lost = 0;
  fake.keys = {};
}

const row = (u: FakeUpload) => ({
  id: u.id, kind: u.kind, dogId: u.dogId, dogName: "Ranger", category: u.category, takenOn: u.takenOn, amount: u.amount, vendor: u.vendor, note: u.note,
  fileName: u.fileName, fileType: u.fileType, fileSize: u.fileSize, storageKey: u.storageKey, seen: u.seen, createdDate: u.createdDate,
  dueOn: u.dueOn, dueFor: u.dueFor,
  // things the Worker must never pass on
  staffNote: "staff leak", seenBy: "Pat Staff", contact: u.contact,
});

/** Answers WCF_MemberDogHealth calls, or undefined for anything else. */
export function dogHealthFake(u: URL, init?: RequestInit): Response | undefined {
  if (!u.pathname.startsWith(HEALTH)) return undefined;
  const route = u.pathname.slice(HEALTH.length);
  const b = init?.method === "POST" ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
  const contact = String(b?.contact ?? u.searchParams.get("contact"));
  fake.asked.push(`${route}:${contact}`);
  const dogs = fake.dogs[contact];
  if (!dogs) return json({ error: "not_found" }, 404);
  if (b && fake.healthNo) return json({ error: fake.healthNo }, 400);
  if (route.startsWith("feeding")) return feeding(route, contact, dogs, b);
  if (route === "heat") fake.heats.push({ id: `a0XWK00000HEAT${++fake.seq}AAA`, contact, dogId: String(b!.dog), on: String(b!.on), signs: b!.signs as string[], note: b!.note as string | null, seen: false });
  if (route === "heat/change") fake.heats = fake.heats.map((h) => (h.id === b!.heat && h.contact === contact ? { ...h, on: String(b!.on), signs: b!.signs as string[], note: b!.note as string | null } : h));
  if (route === "heat/remove") fake.heats = fake.heats.filter((h) => h.id !== b!.heat || h.contact !== contact);
  if (route === "tests") fake.tests[String(b!.upload)] = b!.tests;
  return json({
    contactId: fake.lie ?? contact, handler: dogs.length > 0, dogs: dogs.map((d) => ({ ...d, sex: "Female", microchip: "leak", dna: { testedOn: null, lab: "Made-up Lab", reportNumber: "leak", breeds: [{ name: "Belgian Malinois", percent: 100 }], markers: [], inbreeding: null, father: "Does not match", mother: "Confirmed" } })),
    heats: fake.heats.filter((h) => dogs.some((d) => d.id === h.dogId)).map((h) => ({ ...h, contact: undefined, mine: h.contact === contact, handlerName: "Name leak" })),
    papers: fake.uploads.filter((x) => x.contact === contact && x.kind === "Dog document").map((x) => ({ ...row(x), tests: fake.tests[x.id] ?? [] })),
  });
}

/** The feeding tracker's own routes. Like WCF_DogFeeding: one plan a start day, one line a day, for this Contact and dog only. */
function feeding(route: string, contact: string, dogs: { id: string; name: string }[], b: Record<string, unknown> | null): Response {
  if (b) {
    if (!dogs.some((d) => d.id === b.dog)) return json({ error: "not_your_dog" }, 400);
    let t = fake.feeding.find((x) => x.contact === contact && x.dogId === b.dog);
    if (!t) fake.feeding.push((t = { contact, dogId: String(b.dog), plans: [], days: [], supplies: null }));
    if (route === "feeding/plan") t.plans = [b, ...t.plans.filter((p) => p.startsOn !== b.startsOn)];
    if (route === "feeding/day") t.days = [b, ...t.days.filter((d) => d.day !== b.day)];
    if (route === "feeding/day/remove") t.days = t.days.filter((d) => d.day !== b.day);
    if (route === "feeding/supplies") t.supplies = b.supplies;
    if (route === "feeding/ask") t.asked = new Date().toISOString();
    if (route === "feeding/entry") t.days = [{ day: b.day, open: true, entries: [b.entry], mainG: (b.entry as { grams: number }).grams }, ...t.days.filter((d) => d.day !== b.day)];
    if (route === "feeding/entry/remove" || route === "feeding/done") t.days = t.days.map((d) => (d.day === b.day ? { ...d, ...(b.key ? { entries: [] } : { open: !b.done }) } : d));
  }
  return json({
    contactId: fake.lie ?? contact, handler: dogs.length > 0, note: "leak",
    dogs: dogs.map((d) => {
      const t = fake.feeding.find((x) => x.contact === contact && x.dogId === d.id);
      return { ...d, microchip: "leak", plans: (t?.plans ?? []).map((p) => ({ ...p, id: "a0XWK00000LEAKPAAA" })), days: (t?.days ?? []).map((x) => ({ ...x, id: "a0XWK00000LEAKDAAA", by: "leak" })), supplies: t?.supplies ?? null, copy: t?.plans.length ? `${String(t.plans[0].startsOn)}/1` : null,
        review: { id: "a0XWK00000LEAKRAAA", state: null, askedOn: t?.asked ?? null, steps: t?.asked ? [{ what: "Asked", at: t.asked, by: "leak" }] : [] } };
    }),
    foods: [{ id: "a0XWK00000LEAKFAAA", ref: "FOOD-00001", version: 1, status: "Approved", product: "Sample food", kind: "Dry", claim: "Adult dogs", steps: [{ by: "leak" }] }],
  });
}

/** Answers WCF_MemberHandler calls, or undefined for anything else. */
export async function handlerFake(u: URL, init?: RequestInit): Promise<Response | undefined> {
  if (!u.pathname.startsWith(BASE)) return undefined;
  const route = u.pathname.slice(BASE.length);
  const p = u.searchParams;
  let body: Record<string, unknown> = {};
  if (typeof init?.body === "string") body = JSON.parse(init.body) as Record<string, unknown>;
  const contact = (p.get("contact") ?? (body.contact as string | undefined) ?? "") as string;
  fake.asked.push(`${route}:${contact}`);
  if (route === "due") return dueList(p.get("day") ?? "");
  if (route === "stored") return json({ key: p.get("key"), named: fake.uploads.some((x) => x.storageKey === p.get("key")) });
  const dogs = fake.dogs[contact];
  if (!dogs) return json({ error: "not_found" }, 404);
  const answer = (o: Record<string, unknown>) => json({ ...o, contactId: fake.lie ?? contact });
  const mine = (id: unknown) => fake.uploads.find((x) => x.id === id && x.contact === contact);
  /** One record for each key, and now and then an answer that never arrives. */
  const once = <T>(key: unknown, make: () => T, say: (x: T) => Response): Response => {
    const k = key ? `${route}:${contact}:${String(key)}` : null;
    const x = (k && k in fake.keys ? fake.keys[k] : make()) as T;
    if (k) fake.keys[k] = x;
    return fake.lost > 0 && fake.lost-- ? json({ error: "server_error" }, 500) : say(x);
  };

  if (route === "dog-photo") {
    const dog = p.get("dog") ?? "";
    if (!dogs.some((d) => d.id === dog)) return json({ error: "not_your_dog" }, 400);
    if (init?.method === "POST") {
      fake.photos[dog] = new Uint8Array(await new Response(init.body).arrayBuffer());
      return answer({ dogId: dog, photo: true });
    }
    const pic = fake.photos[dog];
    return pic ? new Response(pic, { headers: { "Content-Type": "image/jpeg", "X-WCF-Contact": fake.fileLie ?? contact } }) : json({ error: "not_found" }, 404);
  }
  if (route === "dog-name") {
    const d = dogs.find((x) => x.id === body.dog);
    if (!d) return json({ error: "not_your_dog" }, 400);
    if (dogs.some((x) => x !== d && x.name === body.name)) return json({ error: "same_name" }, 400);
    d.name = body.name as string;
    return answer({ dogId: d.id, name: d.name, earlier: "leak" });
  }
  if (route === "me") {
    const records = fake.uploads.filter((x) => x.contact === contact && x.kind === "Dog document")
      .map((x) => ({ dogId: x.dogId, category: x.category, takenOn: x.takenOn, dueOn: x.dueOn, dueFor: x.dueFor, createdDate: x.createdDate, staffNote: "staff leak" }));
    return answer({ handler: dogs.length > 0, dogs: dogs.map((d) => ({ ...d, photo: !!fake.photos[d.id], microchip: "leak" })), records, handbook: true });
  }
  if (route === "handbook" || route === "handbook/file") {
    if (!dogs.length) return json({ error: "not_handler" }, 400);
    if (route === "handbook") return answer({ handbook: HANDBOOK, files: ["pdf", "xlsx", "leak"], note: "leak" });
    const type = HANDBOOK_TYPES[p.get("file") as "pdf" | "xlsx"];
    return new Response("%PDF or a workbook", { headers: { "Content-Type": type, "X-WCF-Contact": fake.fileLie ?? contact } });
  }
  if (route === "practice" && init?.method !== "POST") {
    const sessions = fake.sessions.filter((s) => s.contact === contact).sort((a, b) => b.date.localeCompare(a.date))
      .map((s) => ({ ...s, contact: undefined, trainerNote: "staff leak" }));
    const levels = fake.levels.filter((l) => l.contact === contact).map((l) => ({ ...l, trainerNote: "staff leak" }));
    return answer({ dogs, skills: SKILLS, commands: fake.commands, levels, sessions });
  }
  if (route === "practice/level") {
    if (!dogs.some((d) => d.id === body.dog)) return json({ error: "not_your_dog" }, 400);
    if (!SKILLS.includes(body.skill as string)) return json({ error: "bad_request" }, 400);
    const l: FakeLevel = { contact, dogId: body.dog as string, skill: body.skill as string, percent: body.percent as number, on: today() };
    fake.levels = [l, ...fake.levels.filter((x) => !(x.contact === contact && x.dogId === l.dogId && x.skill === l.skill))];
    return answer({ level: { ...l, contact: undefined } });
  }
  if (route === "practice/lesson") return answer({ lesson: fake.lessons[p.get("skill") ?? ""] ?? null });
  if (route === "practice") {
    if (!dogs.length) return json({ error: "not_handler" }, 400);
    if (!dogs.some((d) => d.id === body.dog)) return json({ error: "not_your_dog" }, 400);
    const s: FakeSession = {
      id: `a0YWK00000PR${String(++fake.seq).padStart(4, "0")}AA`, contact, dogId: body.dog as string, date: body.date as string,
      minutes: body.minutes as number, skills: body.skills as string[], note: (body.note as string | null) ?? null, where: body.where ?? null, createdDate: new Date().toISOString(),
    };
    return once(body.saveKey, () => (fake.sessions.push(s), s), (x) => answer({ dogs, session: { ...x, contact: undefined } }));
  }
  if (route === "practice/remove") {
    const s = fake.sessions.find((x) => x.id === body.session && x.contact === contact);
    if (!s) return json({ error: "not_found" }, 404);
    if (Date.now() - Date.parse(s.createdDate) > 14 * 86_400_000) return json({ error: "too_old" }, 400);
    fake.sessions.splice(fake.sessions.indexOf(s), 1);
    return answer({ removed: true });
  }
  if (route === "uploads") {
    const list = fake.uploads.filter((x) => x.contact === contact).reverse();
    const sums = new Map<string, { year: number; month: number; category: string; amount: number; count: number }>();
    for (const x of list) {
      if (x.kind !== "Receipt" || !x.takenOn || x.amount === null) continue;
      const [y, m] = x.takenOn.split("-").map(Number);
      const k = `${y}-${m}-${x.category}`;
      const s = sums.get(k) ?? { year: y, month: m, category: x.category ?? "Other", amount: 0, count: 0 };
      s.amount = Math.round((s.amount + x.amount) * 100) / 100;
      s.count++;
      sums.set(k, s);
    }
    return answer({ dogs, uploads: list.map(row), totals: [...sums.values()] });
  }
  if (route === "expenses") {
    const from = p.get("from")!, to = p.get("to")!;
    const items = fake.uploads.filter((x) => x.contact === contact && x.kind === "Receipt" && x.takenOn! >= from && x.takenOn! <= to)
      .sort((a, b) => a.takenOn!.localeCompare(b.takenOn!))
      .map((x) => ({ date: x.takenOn, vendor: x.vendor, category: x.category, note: x.note, dog: "Ranger", amount: x.amount, staffNote: "staff leak" }));
    return answer({ name: `Person ${contact}`, items, more: fake.moreExpenses });
  }
  if (route === "upload") {
    if (!dogs.length) return json({ error: "not_handler" }, 400);
    if (!dogs.some((d) => d.id === p.get("dog"))) return json({ error: "not_your_dog" }, 400);
    const file = init?.body instanceof Uint8Array ? init.body : init?.body instanceof ArrayBuffer ? new Uint8Array(init.body) : null;
    const up: FakeUpload = {
      id: `a0XWK00000UP${String(++fake.seq).padStart(4, "0")}AA`, contact, kind: p.get("kind")!, dogId: p.get("dog")!, category: p.get("category") || null,
      takenOn: p.get("date") || null, amount: p.get("amount") ? Number(p.get("amount")) : null, vendor: p.get("vendor") || null, note: p.get("note") || null,
      fileName: p.get("name")!, fileType: p.get("type")!, fileSize: file?.length || Number(p.get("size")), storageKey: p.get("key") || null,
      createdDate: new Date().toISOString(), seen: false, file: file?.length ? file : null, autofilled: p.get("autofilled") === "1", changed: p.get("changed") === "1",
      dueOn: p.get("due") || null, dueFor: p.get("dueFor") || null,
    };
    return once(p.get("saveKey"), () => (fake.uploads.push(up), up), (x) => answer({ dogs, upload: row(x) }));
  }
  if (route === "amend") {
    const x = mine(body.upload);
    if (!x) return json({ error: "not_found" }, 404);
    Object.assign(x, { category: body.category, takenOn: body.date, amount: body.amount ?? null, vendor: body.vendor ?? null, note: body.note ?? null, dueOn: body.due ?? null, dueFor: body.dueFor ?? null });
    return answer({ dogs, upload: row(x) });
  }
  if (route === "remove") {
    const x = mine(body.upload);
    if (!x) return json({ error: "not_found" }, 404);
    if (x.seen) return json({ error: "already_seen" }, 400);
    fake.uploads.splice(fake.uploads.indexOf(x), 1);
    return answer({ removed: true, storageKey: x.storageKey });
  }
  if (route === "file") {
    const x = mine(p.get("upload"));
    if (!x?.file) return json({ error: "not_found" }, 404);
    return new Response(x.file, { headers: { "Content-Type": x.fileType, "X-WCF-Contact": fake.fileLie ?? contact } });
  }
  return json({ error: "not_found" }, 404);
}

/** Like WCF_MemberHandler's "due": handlers with a dog record falling due 30 or 7 days after the day, or the day before. */
function dueList(day: string): Response {
  const plus = (n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const days = new Set([plus(30), plus(7), plus(-1)]);
  const people = [...new Set(fake.uploads.filter((x) => x.kind === "Dog document" && x.dueOn && days.has(x.dueOn)).map((x) => x.contact))]
    .filter((c) => fake.emails[c]).map((c) => ({ contactId: c, email: fake.emails[c] }));
  return json({ day: fake.dueDayLie ?? day, people });
}

// ── test helpers ─────────────────────────────────────────────────────────────

export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, ...new Array(200).fill(7)]);
export const PDF = new TextEncoder().encode("%PDF-1.7\n" + "x".repeat(300));
/** An MP4's first bytes: a box size, then "ftyp" and the brand "isom". */
export const MP4 = (n: number) => { const b = new Uint8Array(n); b.set([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]); return b; };

export function salesforce(extra: (u: URL, init?: RequestInit) => Response | Promise<Response> | undefined = () => undefined) {
  return outside((u, init) => {
    if (u.href === `${SF}/services/oauth2/token`) return json({ access_token: "svc-1", instance_url: SF });
    // An unanswered call comes back undefined, and outside() fails the test on it.
    return (async () => (await extra(u, init)) ?? handlerFake(u, init))() as Promise<Response>;
  });
}

export async function member(en: Env, contactId: string, email: string): Promise<Browser> {
  const b = new Browser(en);
  const code = await createInvite(en, { contactId, email, source: "staff" });
  expect((await b.post("/api/member/join", { email, code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
  return b;
}

export const cookie = (b: Browser) => [...b.jar].map(([k, v]) => `${k}=${v}`).join("; ");

/** A form post the way the page sends a receipt or record. */
export async function sendForm(en: Env, b: Browser, fields: Record<string, string>, file: Uint8Array | null, name = "receipt.jpg", key?: string): Promise<Response> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  if (file) form.set("file", new File([file], name));
  const r = new Request("http://x/", { method: "POST", body: form });
  const buf = await r.arrayBuffer();
  return call(en, `${APP}/api/member/handler/file`, {
    method: "POST", write: true, cookie: cookie(b), body: buf,
    headers: { "content-type": r.headers.get("content-type")!, "Content-Length": String(buf.byteLength), "CF-Connecting-IP": "203.0.113.7", ...(key ? { "X-WCF-Save": key } : {}) },
  });
}

export async function putPart(en: Env, b: Browser, token: string, n: number, bytes: Uint8Array): Promise<Response> {
  return call(en, `${APP}/api/member/handler/media/part/${n}`, {
    method: "PUT", write: true, cookie: cookie(b), body: bytes,
    headers: { "X-Upload": token, "Content-Length": String(bytes.byteLength), "content-type": "application/octet-stream", "CF-Connecting-IP": "203.0.113.7" },
  });
}

export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export const receiptFields = (dog: string, over: Record<string, string> = {}) => ({
  kind: "receipt", dog, category: "Food", date: today(), amount: "64.99", vendor: "Sample Pet Supply", note: "Big bag", autofilled: "1", changed: "0", ...over,
});

/** The place every practice needs, for one member and day. Midnight is never still to come. */
export async function placeToken(b: Browser, date: string): Promise<string> {
  const r = await b.post("/api/member/handler/practice/weather", { date, time: "00:00", place: "33458" });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.token as string;
}
