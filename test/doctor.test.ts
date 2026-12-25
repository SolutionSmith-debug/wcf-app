// A participant's primary care doctor (worker/doctor.ts). Salesforce (WCF_AppDoctor) decides who may; these tests check what the
// Worker refuses, sends, logs and tells it, and that nothing goes out twice.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetSampleDoctors } from "../worker/doctor";
import type { Env } from "../worker/types";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, mails } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", ORG = "00DWK000000TEST1AA", USER = "005WK000000DOCTRAA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/doctor/`;
const PERSON = "003WK000001DOCTRAA", MESSAGE = "a7BWK000001DOCTRAA", PRESS = "press-0000000000000001";
const WORDS = "About your patient.\nPlease call us.";
const DOC = { name: "Dr. Example", clinic: "Example Clinic", phone: "(555) 010-0100", email: "office@example.org", permission: true };

type Sent = { to: string; subject: string; text: string; html: string; replyTo?: string };
let sent: Sent[], posts: { path: string; body: Record<string, unknown> }[], panel: Record<string, unknown>, started: Record<string, unknown>;
let refuse: Record<string, [number, string]>, order: string[], mailBreaks: boolean;
const EMAIL = { send: async (m: Sent) => { if (mailBreaks) throw new Error("down"); order.push("email"); sent.push(m); } } as unknown as Env["EMAIL"];
const quiet = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG });
const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, MAIL_MODE: "send", MAIL_FROM: "app@example.org", MAIL_ALLOW: "*", EMAIL });

async function signIn(e: Env): Promise<string> {
  const start = await call(e, `${BASE}/auth/login`);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(e, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
}
async function go(e: Env, path: string, body?: unknown, opts: { write?: boolean; person?: string; key?: string } = {}) {
  const r = await call(e, `${BASE}/api/doctor/${opts.person ?? PERSON}${path}`, body === undefined ? { cookie: await signIn(e) }
    : { method: "POST", cookie: await signIn(e), write: opts.write ?? true, headers: opts.key ? { "X-WCF-Save": opts.key } : undefined, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json<Record<string, unknown>>() };
}
const log = async () => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE 'doctor.%' ORDER BY id").all<Record<string, unknown>>()).results;

beforeEach(async () => {
  for (const t of ["audit_log", "outbox"]) await env.DB.prepare(`DELETE FROM ${t}`).run();
  sent = []; posts = []; order = []; refuse = {}; mailBreaks = false;
  panel = {
    personId: PERSON, personName: "Dana Example", stop: false, score: "LEAK", doctor: { ...DOC, permissionOn: "2026-12-24", by: "Sam", on: "2026-12-24T12:00:00Z", npi: "LEAK" },
    history: [{ id: MESSAGE, way: "Email", state: "Sent", text: "Hi", doctor: "Dr. Example", on: "2026-12-24T12:00:00Z", by: "Sam", key: "LEAK" }, { id: "x", state: "Odd" }],
  };
  started = { personId: PERSON, message: MESSAGE, state: "Sending", fresh: true, email: DOC.email, name: DOC.name };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://test.salesforce.com/services/oauth2/token")
      return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
    if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Doctor", active: true });
    if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
    const path = url.slice(SF.length).split("?")[0];
    if (refuse[path]) return json({ error: refuse[path][1] }, refuse[path][0]);
    if (path === "of") return json(panel);
    posts.push({ path, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    order.push(path);
    return json(path === "start" ? started : panel);
  });
});
afterEach(() => { vi.restoreAllMocks(); resetSampleDoctors(); });

describe("the details", () => {
  it("come field by field, only for the person asked about", async () => {
    const r = await go(quiet, "");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ personName: "Dana Example", stop: false, doctor: DOC });
    expect((r.body.history as unknown[])).toHaveLength(1);
    expect(JSON.stringify(r.body)).not.toContain("LEAK");
    panel.personId = "003WK000009OTHERAA";
    expect((await go(quiet, "")).body).toEqual({ error: "salesforce_unavailable" });
  });
  it("need a staff sign-in, a person and the app's own header", async () => {
    expect((await call(quiet, `${BASE}/api/doctor/${PERSON}`)).status).toBe(401);
    expect((await go(quiet, "", undefined, { person: "001WK000001DOCTRAA" })).status).toBe(400);
    expect((await go(quiet, "", DOC, { write: false })).status).toBe(403);
    expect(posts).toEqual([]);
  });
  it("are cleaned, saved, and logged without the doctor", async () => {
    expect((await go(quiet, "", { ...DOC, name: "  Dr.\n Example ", email: "Office@Example.org" })).status).toBe(200);
    expect(posts).toEqual([{ path: "save", body: { person: PERSON, ...DOC } }]);
    expect((await go(quiet, "/remove", {})).status).toBe(200);
    expect(await log()).toEqual([{ action: "doctor.save", record_id: PERSON, outcome: "ok", detail: null }, { action: "doctor.remove", record_id: PERSON, outcome: "ok", detail: null }]);
  });
  it("say what is missing or wrong", async () => {
    for (const [change, error] of [[{ name: "", clinic: " " }, "need_who"], [{ phone: null, email: "" }, "need_way"], [{ phone: "ask" }, "bad_phone"], [{ email: "office" }, "bad_email"],
      [{ permission: "yes" }, "bad_request"], [{ name: "x".repeat(81) }, "bad_request"], [{ person: "003WK000009OTHERAA" }, "bad_request"]] as const)
      expect(await go(quiet, "", { ...DOC, ...change })).toEqual({ status: 400, body: { error } });
    expect(posts).toEqual([]);
  });
  it("pass on that someone may not see them, and that it is their own record", async () => {
    refuse.of = [403, "forbidden"];
    expect(await go(quiet, "")).toEqual({ status: 403, body: { error: "forbidden" } });
    refuse.of = [403, "own_record"];
    expect(await go(quiet, "")).toEqual({ status: 403, body: { error: "own_record" } });
    refuse.save = [403, "forbidden"];
    await go(quiet, "", DOC);
    expect(await log()).toEqual([{ action: "doctor.save", record_id: PERSON, outcome: "denied", detail: "forbidden" }]);
  });
});

describe("an email to the doctor", () => {
  const mail = { text: WORDS, key: PRESS };
  it("is kept, sent to the address on file, then logged, in that order", async () => {
    const r = await go(live, "/email", mail);
    expect(r.body).toMatchObject({ state: "sent", panel: { personName: "Dana Example" } });
    expect(order).toEqual(["start", "email", "done"]);
    expect(posts.map((p) => p.body)).toEqual([{ person: PERSON, text: WORDS, key: PRESS }, { message: MESSAGE, result: "sent" }]);
    expect(sent[0]).toMatchObject({ to: DOC.email, subject: "A message from Warriors Choice Foundation", replyTo: "info@warriorschoice.org" });
    expect(sent[0].text).toContain("Hello Dr. Example,");
    expect(sent[0].text).toContain(WORDS);
    expect(sent[0].text + sent[0].html).not.toContain("Sam Doctor");
    expect(JSON.stringify(await log())).not.toMatch(/patient|example/i);
  });
  it("can't be sent to an address in the request", async () => {
    expect((await go(live, "/email", { ...mail, email: "someone@example.net" })).status).toBe(400);
    expect(sent).toEqual([]);
  });
  it("is held where real email is off", async () => {
    expect((await go(quiet, "/email", mail)).body).toMatchObject({ state: "held" });
    expect(posts.at(-1)!.body).toEqual({ message: MESSAGE, result: "held" });
    expect(await mails(quiet)).toHaveLength(1);
  });
  it("never goes out twice for one press", async () => {
    started = { ...started, fresh: false, state: "Sent" };
    expect((await go(live, "/email", mail)).body).toEqual({ state: "sent", panel: null });
    started = { ...started, fresh: false, state: "Sending" };
    expect(await go(live, "/email", mail)).toEqual({ status: 409, body: { error: "unsure" } });
    expect(sent).toEqual([]);
  });
  it("says so when it can't go, isn't allowed, or couldn't be logged", async () => {
    mailBreaks = true;
    expect(await go(live, "/email", mail)).toEqual({ status: 502, body: { error: "email_failed" } });
    expect(posts.at(-1)!.body).toEqual({ message: MESSAGE, result: "failed" });
    mailBreaks = false;
    refuse.done = [500, "server_error"];
    expect((await go(live, "/email", mail)).body).toEqual({ state: "sent", panel: null });
    for (const code of ["do_not_contact", "no_email", "too_many"]) {
      refuse.start = [409, code];
      expect(await go(live, "/email", mail)).toEqual({ status: 409, body: { error: code } });
    }
    expect(sent).toHaveLength(1);
  });
  it("needs words, and not too many", async () => {
    expect((await go(live, "/email", { text: " ", key: PRESS })).body).toEqual({ error: "empty" });
    expect((await go(live, "/email", { text: "x".repeat(1001), key: PRESS })).body).toEqual({ error: "message_too_long" });
    expect(posts).toEqual([]);
  });
});

describe("a call to the doctor", () => {
  it("is logged with its key, and the note stays out of the activity log", async () => {
    expect((await go(quiet, "/call", { result: "reached", note: " Spoke to the office " }, { key: PRESS })).status).toBe(200);
    expect(posts).toEqual([{ path: "call", body: { person: PERSON, result: "reached", note: "Spoke to the office", key: PRESS } }]);
    expect(await log()).toEqual([{ action: "doctor.call", record_id: PERSON, outcome: "ok", detail: "reached" }]);
    expect((await go(quiet, "/call", { result: "spoke", note: "" })).status).toBe(400);
    expect((await go(quiet, "/call", { result: "voicemail", note: "x".repeat(501) })).body).toEqual({ error: "call_note_too_long" });
  });
});

it("works with sample data: added, written to once, and called", async () => {
  const e = makeEnv({ DEV_MOCK: "1" }), L = "http://localhost:5173", cookie = cookieFrom(await call(e, `${L}/auth/login`)), at = `${L}/api/doctor/003SAMPLE0000002`;
  const ask = async (path: string, body: unknown) => (await call(e, at + path, { method: "POST", cookie, write: true, body: JSON.stringify(body) })).json<{ history: unknown[]; panel: { history: unknown[] } | null; error?: string }>();
  expect((await ask("/email", { text: WORDS, key: PRESS })).error).toBe("no_email");
  await ask("", DOC);
  expect((await ask("/email", { text: WORDS, key: PRESS })).panel!.history).toHaveLength(1);
  expect((await ask("/email", { text: WORDS, key: PRESS })).panel).toBeNull();
  expect((await ask("/call", { result: "no_answer", note: "" })).history).toHaveLength(2);
});
