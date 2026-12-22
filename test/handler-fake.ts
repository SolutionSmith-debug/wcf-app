// A stand-in for the Apex class WCF_MemberHandler, keyed by Contact, so tests can show the Worker
// asks only for the signed-in member's own things and refuses answers about anyone else.
import { expect } from "vitest";
import { call } from "./helpers";
import { APP, Browser, CONTACT_A, CONTACT_B, GOOD_PW, json, outside } from "./member-helpers";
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
  createdDate: string; seen: boolean; file: Uint8Array | null; autofilled: boolean; changed: boolean;
}

export const fake = {
  dogs: {} as Record<string, { id: string; name: string }[]>,
  uploads: [] as FakeUpload[],
  /** When set, every answer names this Contact instead of the one asked about. */
  lie: null as string | null,
  /** When set, the file answer's X-WCF-Contact says this. */
  fileLie: null as string | null,
  seq: 0,
  asked: [] as string[],
};

export function resetFake(): void {
  fake.dogs = { [CONTACT_A]: [{ id: DOG_A, name: "Ranger" }], [CONTACT_B]: [{ id: DOG_B, name: "Scout" }], [CONTACT_C]: [] };
  fake.uploads = [];
  fake.lie = null;
  fake.fileLie = null;
  fake.seq = 0;
  fake.asked = [];
}

const row = (u: FakeUpload) => ({
  id: u.id, kind: u.kind, dogId: u.dogId, dogName: "Ranger", category: u.category, takenOn: u.takenOn, amount: u.amount, vendor: u.vendor, note: u.note,
  fileName: u.fileName, fileType: u.fileType, fileSize: u.fileSize, storageKey: u.storageKey, seen: u.seen, createdDate: u.createdDate,
  // things the Worker must never pass on
  staffNote: "staff leak", seenBy: "Pat Staff", contact: u.contact,
});

/** Answers WCF_MemberHandler calls, or undefined for anything else. */
export async function handlerFake(u: URL, init?: RequestInit): Promise<Response | undefined> {
  if (!u.pathname.startsWith(BASE)) return undefined;
  const route = u.pathname.slice(BASE.length);
  const p = u.searchParams;
  let body: Record<string, unknown> = {};
  if (typeof init?.body === "string") body = JSON.parse(init.body) as Record<string, unknown>;
  const contact = (p.get("contact") ?? (body.contact as string | undefined) ?? "") as string;
  fake.asked.push(`${route}:${contact}`);
  const dogs = fake.dogs[contact];
  if (!dogs) return json({ error: "not_found" }, 404);
  const answer = (o: Record<string, unknown>) => json({ ...o, contactId: fake.lie ?? contact });
  const mine = (id: unknown) => fake.uploads.find((x) => x.id === id && x.contact === contact);

  if (route === "me") return answer({ handler: dogs.length > 0, dogs: dogs.map((d) => ({ ...d, microchip: "leak" })) });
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
  if (route === "upload") {
    if (!dogs.length) return json({ error: "not_handler" }, 400);
    if (!dogs.some((d) => d.id === p.get("dog"))) return json({ error: "not_your_dog" }, 400);
    const file = init?.body instanceof Uint8Array ? init.body : init?.body instanceof ArrayBuffer ? new Uint8Array(init.body) : null;
    const up: FakeUpload = {
      id: `a0XWK00000UP${String(++fake.seq).padStart(4, "0")}AA`, contact, kind: p.get("kind")!, dogId: p.get("dog")!, category: p.get("category") || null,
      takenOn: p.get("date") || null, amount: p.get("amount") ? Number(p.get("amount")) : null, vendor: p.get("vendor") || null, note: p.get("note") || null,
      fileName: p.get("name")!, fileType: p.get("type")!, fileSize: file?.length || Number(p.get("size")), storageKey: p.get("key") || null,
      createdDate: new Date().toISOString(), seen: false, file: file?.length ? file : null, autofilled: p.get("autofilled") === "1", changed: p.get("changed") === "1",
    };
    fake.uploads.push(up);
    return answer({ dogs, upload: row(up) });
  }
  if (route === "amend") {
    const x = mine(body.upload);
    if (!x) return json({ error: "not_found" }, 404);
    Object.assign(x, { category: body.category, takenOn: body.date, amount: body.amount ?? null, vendor: body.vendor ?? null, note: body.note ?? null });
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
  expect((await b.post("/api/member/join", { email, code, password: GOOD_PW, accept: true })).status).toBe(200);
  return b;
}

export const cookie = (b: Browser) => [...b.jar].map(([k, v]) => `${k}=${v}`).join("; ");

/** A form post the way the page sends a receipt or record. */
export async function sendForm(en: Env, b: Browser, fields: Record<string, string>, file: Uint8Array | null, name = "receipt.jpg"): Promise<Response> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  if (file) form.set("file", new File([file], name));
  const r = new Request("http://x/", { method: "POST", body: form });
  const buf = await r.arrayBuffer();
  return call(en, `${APP}/api/member/handler/file`, {
    method: "POST", write: true, cookie: cookie(b), body: buf,
    headers: { "content-type": r.headers.get("content-type")!, "Content-Length": String(buf.byteLength), "CF-Connecting-IP": "203.0.113.7" },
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
