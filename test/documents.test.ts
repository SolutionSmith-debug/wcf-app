// Documents for dogs and programs (worker/documents.ts). Each is a Salesforce File and Salesforce (WCF_AppDocuments) decides who gets
// them; these tests check what the Worker takes, refuses, passes on and logs, and the small rules the pages share. All made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import APEX from "../salesforce/classes/WCF_AppDocuments.cls?raw";
import { DOG_KINDS, FILE_TYPES, MAX_FILE, PROGRAM_KINDS, PROGRAM_PLACES, docTabsFor, matches, nameFrom, opensHere, runsOut, sizeWords, typeWord, withDog, type DocList, type StaffDoc } from "../src/lib/documents";
import { cleanDetails, fileKind } from "../worker/documents";
import { samplePdf } from "../worker/documents-sample";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json } from "./member-helpers";
import { testJpeg } from "./photo-fake";

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TREGCAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfappdocs/v1/`;
const DOG = "a0XWK000000DOG1AAA", OTHER = "a0XWK000000DOG2AAA", DOC = "069WK00000DOCS1AAA", VERSION = "068WK00000VERS2AAA", FIRST = "068WK00000VERS1AAA", KEY = "press-0000000000000001", SEEN = "0123456789abcdef01234567";
const PDF = samplePdf("A made-up page");
const bytes = (s: string) => new TextEncoder().encode(s);

const doc = (over: Record<string, unknown> = {}) => ({
  doc: DOC, version: VERSION, name: "Rabies certificate", type: "pdf", size: 1200, addedAt: "2026-12-20T15:00:00Z", addedBy: "Sam Staff", dogId: DOG, dogName: "Sampledog", under: null, seen: SEEN, kind: "Vaccination record",
  on: "2026-01-05", until: "2027-01-05", note: "A made-up note.", offAt: null, offBy: null, earlier: [{ version: FIRST, type: "pdf", size: 900, addedAt: "2026-01-05T15:00:00Z", addedBy: "Sam Staff", checksum: "leak-me" }], checksum: "leak-me", ...over,
});
const DETAILS = { name: "Rabies certificate", kind: "Vaccination record", on: "2026-01-05", until: null, note: null };

let asked: { method: string; path: string; q: Record<string, string>; body: Uint8Array | null }[], refuse: [number, string] | null, file: { bytes: Uint8Array; type: string; doc: string; name: string }, more: Record<string, unknown>;
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM audit_log").run();
  asked = []; refuse = null; more = {};
  file = { bytes: PDF, type: "pdf", doc: DOC, name: "Rabies+certificate+%26+tag" };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Staff", active: true });
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    const u = new URL(url), path = url.slice(SF.length).split("?")[0], raw = init?.body, q = Object.fromEntries(u.searchParams);
    const body = raw === undefined || raw === null ? null : typeof raw === "string" ? bytes(raw) : new Uint8Array(await new Response(raw).arrayBuffer());
    asked.push({ method: init?.method ?? "GET", path, q, body });
    if (refuse) return json({ error: refuse[1] }, refuse[0]);
    if (path === "file") return new Response(new Uint8Array(file.bytes), { headers: { "X-WCF-Contact": file.doc, "X-WCF-Type": file.type, "X-WCF-Name": file.name } });
    const place = q.place ?? (body ? (JSON.parse(new TextDecoder().decode(body)) as { place: string }).place : "");
    return json({ place, mayChange: true, documents: [doc()], off: [], doc: DOC, ...more });
  });
});
afterEach(() => vi.restoreAllMocks());

async function signIn(): Promise<string> {
  const state = new URL((await call(live, `${BASE}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(live, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
const at = (path: string) => `${BASE}/api/documents/${path}`;
async function read(path: string) {
  const r = await call(live, at(path), { cookie: await signIn() }), text = await r.text();
  return { status: r.status, text, body: JSON.parse(text) as DocList & { error?: string } };
}
async function send(path: string, body: unknown, opts: { write?: boolean } = {}) {
  const r = await call(live, at(path), { method: "POST", cookie: await signIn(), write: opts.write ?? true, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
}
async function upload(path: string, fields: Record<string, string>, sent: Uint8Array | null, name = "paper.pdf", opts: { key?: string | null; write?: boolean } = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (sent) form.append("file", new File([new Uint8Array(sent)], name));
  const packed = new Response(form), body = await packed.arrayBuffer(), key = opts.key === undefined ? KEY : opts.key;
  const r = await call(live, at(path), { method: "POST", cookie: await signIn(), write: opts.write ?? true, body, headers: { "content-type": packed.headers.get("content-type")!, "content-length": String(body.byteLength), ...(key ? { "X-WCF-Save": key } : {}) } });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
}
const log = async () => (await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'document.%' ORDER BY id").all<Record<string, unknown>>()).results;

describe("reading", () => {
  it("passes on the fields it knows, newest first, and drops a row it can't read", async () => {
    more = { documents: [doc({ doc: "069WK00000DOCS2AAA", addedAt: "2026-01-01T15:00:00Z", kind: "", on: "soon" }), doc(), doc({ seen: "short" }), { doc: "odd" }], shots: [{ id: "a0YWK000000SHOTAAA", what: "Rabies", on: "2026-01-05", due: "2027-01-05", vet: "leak-me" }, { id: "odd" }], visits: null };
    const { text, body } = await read(DOG);
    expect(asked).toEqual([{ method: "GET", path: "dog", q: { place: DOG }, body: null }]);
    expect(body.documents.map((d) => d.doc)).toEqual([DOC, "069WK00000DOCS2AAA"]);
    expect(body.documents[0]).toMatchObject({ version: VERSION, name: "Rabies certificate", until: "2027-01-05", earlier: [{ version: FIRST }], fileUrl: `${SFHOST}/lightning/r/ContentDocument/${DOC}/view` });
    expect(body.documents[1]).toMatchObject({ kind: null, on: null });
    expect(body.shots).toEqual([{ id: "a0YWK000000SHOTAAA", what: "Rabies", on: "2026-01-05", due: "2027-01-05" }]);
    // Not open to this person is not the same as none.
    expect(body.visits).toBeNull();
    expect(text).not.toContain("leak-me");
  });
  it("asks for a program or for every dog by name, and never takes an answer about something else", async () => {
    for (const p of ["dogs", ...PROGRAM_PLACES]) expect((await read(p)).status).toBe(200);
    expect(asked.map((a) => [a.path, a.q.place])).toEqual([["list", "dogs"], ["list", "resiliency"], ["list", "k9"], ["list", "community"]]);
    more = { place: OTHER };
    expect((await read(DOG)).status).toBe(502);
  });
  it("needs a staff sign-in and a real place, and says so when Salesforce refuses", async () => {
    for (const p of [DOG, `${DOG}/file/${DOC}`]) expect((await call(live, at(p))).status).toBe(401);
    for (const p of ["donors", "003WK000000PERSON", `${DOG}?all=1`, "a0XSAMPLE0009001", `${DOG}/file/nope`, `${DOG}/file/${VERSION}`, `${DOG}/file/${DOC}/${DOC}`, `dogs/file/${DOC}`]) expect((await read(p)).status, p).toBe(400);
    expect(asked).toEqual([]);
    refuse = [403, "forbidden"];
    expect(await read("community")).toMatchObject({ status: 403, body: { error: "forbidden" } });
  });
});

describe("opening a file", () => {
  const get = async (path: string) => call(live, at(path), { cookie: await signIn() });
  it("hands over what is in the file, under its name, and never to be shown inside a page", async () => {
    const r = await get(`${DOG}/file/${DOC}/${FIRST}`);
    expect(asked[0]).toMatchObject({ path: "file", q: { place: DOG, doc: DOC, version: FIRST } });
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(PDF);
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect(r.headers.get("content-disposition")).toContain("Rabies certificate");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toContain("no-store");
  });
  it("goes by the bytes: a web page named .pdf opens in Salesforce instead, like one too big, and another document's file never opens", async () => {
    file = { ...file, bytes: bytes("<html><script>alert(1)</script></html>") };
    const there = [302, `${SFHOST}/lightning/r/ContentDocument/${DOC}/view`], went = async () => { const r = await get(`${DOG}/file/${DOC}`); return [r.status, r.headers.get("location")]; };
    expect(await went()).toEqual(there);
    file = { ...file, bytes: PDF, doc: "069WK00000DOCS9AAA" };
    expect((await get(`${DOG}/file/${DOC}`)).status).toBe(502);
    refuse = [409, "too_big"];
    expect(await went()).toEqual(there);
  });
});

describe("adding and replacing", () => {
  it("sends the file as it is, with what staff said about it, and logs the step alone", async () => {
    const r = await upload(`${DOG}/add`, { name: " Rabies certificate ", kind: "Vaccination record", on: "2026-01-05", note: "A made-up note." }, PDF);
    expect(r.status).toBe(200);
    expect(asked[0]).toMatchObject({ method: "POST", path: "add", q: { place: DOG, key: expect.any(String), name: "Rabies certificate", kind: "Vaccination record", on: "2026-01-05", note: "A made-up note.", type: "pdf" } });
    expect(asked[0].q).not.toHaveProperty("until");
    expect(asked[0].body).toEqual(PDF);
    const rows = await log();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: "document.add", record_id: DOC, outcome: "ok" });
    expect(JSON.stringify(rows)).not.toMatch(/Rabies|Vaccination|made-up/);
  });
  it("puts a newer version on the document someone was looking at", async () => {
    expect((await upload("resiliency/newer", { doc: DOC, seen: SEEN }, PDF, "paper.pdf", { key: null })).status).toBe(200);
    expect(asked[0]).toMatchObject({ path: "newer", q: { place: "resiliency", doc: DOC, seen: SEEN, type: "pdf" } });
    refuse = [409, "changed"];
    expect(await upload("resiliency/newer", { doc: DOC, seen: SEEN }, PDF)).toEqual({ status: 409, body: { error: "doc_changed" } });
    expect((await log()).map((x) => [x.action, x.outcome, x.detail])).toEqual([["document.newer", "ok", null], ["document.newer", "error", "changed"]]);
  });
  it("leaves out where a photo was taken", async () => {
    const photo = testJpeg(480, 360, { exif: "GPS 1.0 2.0" });
    expect(new TextDecoder("latin1").decode(photo)).toContain("Exif");
    expect((await upload(`${DOG}/add`, { name: "Paper", kind: "Other" }, photo, "IMG_1.jpg")).status).toBe(200);
    expect(asked[0].q.type).toBe("jpg");
    expect(new TextDecoder("latin1").decode(asked[0].body!)).not.toContain("Exif");
  });
  it("refuses what isn't a document, is empty, too big or in no form it knows, before Salesforce hears of it", async () => {
    const ok = { name: "Paper", kind: "Other" };
    expect((await upload(`${DOG}/add`, ok, bytes("MZ program"), "paper.pdf")).body).toEqual({ error: "bad_file" });
    expect((await upload(`${DOG}/add`, ok, null)).body).toEqual({ error: "no_file" });
    expect((await upload(`${DOG}/add`, ok, new Uint8Array())).body).toEqual({ error: "no_file" });
    expect(await upload(`${DOG}/add`, ok, new Uint8Array(MAX_FILE + 100_000))).toEqual({ status: 413, body: { error: "too_big" } });
    expect((await upload(`${DOG}/add`, { ...ok, dogId: OTHER }, PDF)).body).toEqual({ error: "bad_request" });
    expect((await upload(`${DOG}/add`, ok, PDF, "paper.pdf", { key: null })).status).toBe(400);
    expect((await upload("dogs/add", ok, PDF)).status).toBe(400);
    expect((await upload(`${DOG}/add`, ok, PDF, "paper.pdf", { write: false })).status).toBe(403);
    expect((await upload(`${DOG}/newer`, { doc: DOC, seen: "x" }, PDF)).status).toBe(400);
    expect(asked).toEqual([]);
  });
  it("knows Word, Excel and PowerPoint by what is in them, and takes none with macros", () => {
    const office = (part: string, extra = "") => new Uint8Array([0x50, 0x4b, 3, 4, ...bytes(`[Content_Types].xml ${part} ${extra}`)]);
    expect(fileKind(office("word/document.xml"), "Letter.DOCX")).toBe("docx");
    expect(fileKind(office("xl/workbook.xml"), "list.xlsx")).toBe("xlsx");
    expect(fileKind(office("ppt/presentation.xml"), "talk.pptx")).toBe("pptx");
    expect(fileKind(office("word/document.xml", "word/vbaProject.bin"), "letter.docx")).toBeNull();
    expect(fileKind(office("word/document.xml"), "letter.docm")).toBeNull();
    expect(fileKind(office("word/document.xml"), "sheet.xlsx")).toBeNull();
    expect(fileKind(PDF, "anything.exe")).toBe("pdf");
  });
});

describe("changing, taking off and putting back", () => {
  it("sends every detail, so a field left empty is cleared", async () => {
    expect((await send(`${DOG}/save`, { doc: DOC, seen: SEEN, ...DETAILS })).status).toBe(200);
    expect(JSON.parse(new TextDecoder().decode(asked[0].body!))).toEqual({ place: DOG, doc: DOC, seen: SEEN, ...DETAILS });
    for (const step of ["off", "back"]) expect((await send(`k9/${step}`, { doc: DOC })).status).toBe(200);
    expect(asked.slice(1).map((a) => [a.path, new TextDecoder().decode(a.body!)])).toEqual([["off", `{"place":"k9","doc":"${DOC}"}`], ["back", `{"place":"k9","doc":"${DOC}"}`]]);
    expect((await log()).map((x) => [x.action, x.record_id])).toEqual([["document.save", DOC], ["document.off", DOC], ["document.back", DOC]]);
  });
  it("refuses a half form, another place's kind, a day that isn't one, and a call from outside the app", async () => {
    const full = { doc: DOC, seen: SEEN, ...DETAILS };
    for (const [b, error] of [[{ ...full, name: "  " }, "bad_name"], [{ ...full, kind: "Report" }, "bad_request"], [{ ...full, on: "2026-02-30" }, "bad_date"], [{ ...full, extra: 1 }, "bad_request"], [{ doc: DOC, seen: SEEN, name: "Paper" }, "bad_request"], [{ ...full, note: "x".repeat(256) }, "bad_request"], [{ ...full, seen: null }, "bad_request"]] as const)
      expect((await send(`${DOG}/save`, b)).body, JSON.stringify(b)).toEqual({ error });
    expect((await send("dogs/off", { doc: DOC })).status).toBe(400);
    expect((await send(`${DOG}/off`, { doc: DOC, place: OTHER })).status).toBe(400);
    expect((await send(`${DOG}/off`, { doc: DOC }, { write: false })).status).toBe(403);
    expect(asked).toEqual([]);
  });
  it("says a file on another record is changed there, and logs who was refused", async () => {
    refuse = [409, "elsewhere"];
    expect(await send(`${DOG}/off`, { doc: DOC })).toEqual({ status: 409, body: { error: "doc_elsewhere" } });
    refuse = [403, "forbidden"];
    expect((await send(`${DOG}/off`, { doc: DOC })).status).toBe(403);
    expect((await log()).map((x) => x.outcome)).toEqual(["error", "denied"]);
  });
});

describe("the sample documents", () => {
  const sample = makeEnv({ DEV_MOCK: "1" });
  it("open, change, come off and go back on this computer only", async () => {
    const login = await call(sample, `${LOCAL}/auth/login`), cookie = cookieFrom(login), url = `${LOCAL}/api/documents/community`;
    const list = async (path = "", body?: unknown) => (await call(sample, url + path, { cookie, ...(body ? { method: "POST", write: true, body: JSON.stringify(body) } : {}) })).json<DocList>();
    const before = await list(), first = before.documents[0];
    const off = await list("/off", { doc: first.doc });
    expect([off.documents.length, off.off.map((d) => d.doc)]).toEqual([before.documents.length - 1, [first.doc]]);
    expect((await list("/back", { doc: first.doc })).documents).toHaveLength(before.documents.length);
    const r = await call(sample, `${url}/file/${first.doc}`, { cookie });
    expect([r.status, r.headers.get("content-type")]).toEqual([200, "application/pdf"]);
    await r.body?.cancel();
  });
});

describe("rules the pages share", () => {
  const d = (over: Partial<StaffDoc> = {}) => ({ ...doc(), fileUrl: null, earlier: [], ...over }) as unknown as StaffDoc;
  it("has the same kinds, programs and file types as Salesforce", () => {
    const listed = (name: string) => [...new RegExp(`${name} = new (?:List|Set)<String>\\{([^}]*)\\}`).exec(APEX)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(listed("DOG_KINDS")).toEqual(DOG_KINDS);
    expect(listed("PROGRAM_KINDS")).toEqual(PROGRAM_KINDS);
    expect(listed("TYPES").sort()).toEqual(Object.keys(FILE_TYPES).sort());
    expect(APEX).toContain(`MAX_FILE = ${MAX_FILE},`);
    expect(APEX).toContain("{ WCF_AppTracks.RESILIENCY, WCF_AppTracks.K9, WCF_AppTracks.COMMUNITY }");
  });
  it("offers each track its own tabs, and everyone else all of them", () => {
    expect([null, "k9", "resiliency", "community", "facilitator"].map((t) => docTabsFor(t as never))).toEqual([["dogs", "resiliency", "k9", "community"], ["dogs", "k9"], ["resiliency"], ["community"], []]);
  });
  it("says when one ran out or soon will, up to its last day", () => {
    expect(["2026-12-30", "2026-12-31", "2027-03-01", "2027-03-02", null].map((u) => runsOut(u, "2026-12-31"))).toEqual(["out", "soon", "soon", null, null]);
  });
  it("finds a document by the start of any word in it, its kind, its note or its dog", () => {
    expect(["rab", "samp vacc", "certificate pdf", "", "made"].map((t) => matches(d(), t))).toEqual([true, true, true, true, true]);
    expect(["abies", "rab luna"].map((t) => matches(d(), t))).toEqual([false, false]);
  });
  it("starts a name from the file's own, and sizes and types read as words", () => {
    expect([nameFrom("Rabies_cert 2026.pdf"), nameFrom("v1.2 plan.docx"), nameFrom(".pdf")]).toEqual(["Rabies cert 2026", "v1.2 plan", ""]);
    expect([sizeWords(400), sizeWords(1_200_000), sizeWords(null), typeWord("jpeg"), typeWord("csv"), typeWord(null)]).toEqual(["1 KB", "1.2 MB", null, "Photo", "CSV", "File"]);
    expect([opensHere(d()), opensHere(d({ type: "csv" })), opensHere(d({ size: MAX_FILE + 1 }))]).toEqual([true, false, false]);
    expect(cleanDetails("k9", { name: "Lease", kind: "Agreement or contract", on: "", until: "2027-02-01" })).toEqual({ name: "Lease", kind: "Agreement or contract", on: null, until: "2027-02-01", note: null });
  });
  it("puts one dog's new list among every dog's, and a file on two dogs changes on both", () => {
    const list = (place: string, documents: StaffDoc[], off: StaffDoc[] = []): DocList => ({ place, mayChange: true, documents, off, shots: null, visits: null });
    const all = list("dogs", [d({ name: "Old name" }), d({ name: "Old name", dogId: OTHER, dogName: "Second" }), d({ doc: "069WK00000DOCS3AAA", name: "Gone now" })]);
    const got = withDog(all, list(DOG, [d({ name: "New name", dogName: null }), d({ doc: "069WK00000DOCS4AAA", under: "Vaccination" })]), "Sampledog");
    expect(got.documents.map((x) => [x.name, x.dogName])).toEqual([["New name", "Sampledog"], ["New name", "Second"]]);
  });
});
