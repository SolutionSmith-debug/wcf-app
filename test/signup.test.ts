// Creating a volunteer or donor account without an invitation (Seth, Dec 23 2026: "Anyone, after an emailed code").
// Every name and address here is made up. Salesforce, the breached-password list and Cloudflare are fakes.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { APP, BREACHED, Browser, CONTACT_A, CONTACT_B, GOOD_PHOTO, GOOD_PW, SF_SERVICE, json, lastCode, mails, notCode, outside, type Seen } from "./member-helpers";
import { PHOTO_PATH } from "./photo-fake";
import { createInvite } from "../worker/member-store";
import { SITEVERIFY } from "../worker/turnstile";
import { personName } from "../worker/signup";
import { NOTICE_VERSION } from "../src/legal/version";
import type { AccountStatus, Env, ReviewRow } from "../worker/types";

const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA";
const SAM = "sam@example.org";
const NEW_ID = "003WK0000000NEWWAA";
const PLACE = "/services/apexrest/wcfmembersignup/v1/account";
const on = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG, ...SF_SERVICE, SUPPORTER_SIGNUP: "1", TURNSTILE_SITE_KEY: undefined, TURNSTILE_SECRET: undefined });

/** What Salesforce says about who this is, and whether it takes the photo. */
let place: (b: Record<string, unknown>) => Response;
let photo: "ok" | "down" | "dropped" = "ok";
/** The connection to Salesforce drops: no answer at all. */
const dropped = (): never => { throw new TypeError("Network connection lost."); };
const world = (): Seen[] => outside((u, init) => {
  if (u.pathname === PLACE && init?.method === "POST") return u.search ? json({ error: "bad_request" }, 400) : place(JSON.parse(String(init.body)) as Record<string, unknown>);
  if (u.pathname === `${PHOTO_PATH}photo` && photo === "dropped") return dropped();
  if (u.pathname === `${PHOTO_PATH}photo` && photo === "down") return json({ error: "server_error" }, 500);
  if (u.href === "https://test.salesforce.com/services/oauth2/token")
    return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF_SERVICE.SF_MEMBER_URL, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
  if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
  if (u.pathname.endsWith("/wcfapp/v1/person")) return json({ person: { id: u.searchParams.get("id"), name: "Ann Example", email: SAM }, tracks: [], outreach: [] });
  return undefined;
});
const placed = (seen: Seen[]) => seen.filter((s) => new URL(s.url).pathname === PLACE).map((s) => JSON.parse(s.body!) as Record<string, unknown>);
const photos = (seen: Seen[]) => seen.filter((s) => new URL(s.url).pathname === `${PHOTO_PATH}photo`).map((s) => new URL(s.url).searchParams.get("contact"));
const rows = async <T,>(sql: string) => (await env.DB.prepare(sql).all<T>()).results;
const audit = () => rows<{ action: string; record_id: string | null; outcome: string; detail: string | null }>("SELECT action, record_id, outcome, detail FROM audit_log ORDER BY id");
const form = (code: string, over: Record<string, unknown> = {}) => ({ code, first: "Sam", last: "O'Sample", password: GOOD_PW, photo: GOOD_PHOTO, accept: true, notices: NOTICE_VERSION, shared: false, ...over });
async function started(e: Env = on, email = SAM): Promise<{ b: Browser; code: string }> {
  const b = new Browser(e);
  expect(await b.post("/api/member/signup/start", { email })).toEqual({ status: 200, body: { ok: true } });
  return { b, code: await lastCode(e, email) };
}
async function staff(): Promise<string> {
  const login = await call(on, `${APP}/auth/login`);
  const state = new URL(login.headers.get("location")!).searchParams.get("state")!;
  return cookieFrom(await call(on, `${APP}/auth/callback?code=abc&state=${state}`));
}

beforeEach(async () => {
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "member_passkeys", "member_challenges", "throttle", "outbox", "app_state", "audit_log", "sessions"]) await env.DB.exec(`DELETE FROM ${t}`);
  place = () => json({ result: "new", reason: null, contactId: NEW_ID, name: "leak" });
  photo = "ok";
});
afterEach(() => vi.restoreAllMocks());

describe("whether the app takes sign-ups", () => {
  it("only while it's switched on, Salesforce is connected, and real email has the bot check", async () => {
    world();
    const open = async (over: Partial<Env>) => (await (await new Browser(makeEnv({ ...on, ...over })).go("/api/member/signup")).json<{ open: boolean }>()).open;
    expect(await open({})).toBe(true);
    for (const off of [{ SUPPORTER_SIGNUP: "0" }, { SUPPORTER_SIGNUP: undefined }, { SUPPORTER_SIGNUP: "true" }, { SF_MEMBER_CLIENT_SECRET: undefined }, { MAIL_MODE: "send" }]) {
      expect(await open(off as Partial<Env>), JSON.stringify(off)).toBe(false);
      const b = new Browser(makeEnv({ ...on, ...off } as Partial<Env>));
      expect((await b.go("/api/member/signup/start", { method: "POST", body: { email: SAM } })).status, JSON.stringify(off)).toBe(503);
      expect((await b.go("/api/member/signup/finish", { method: "POST", body: form("123456") })).status, JSON.stringify(off)).toBe(503);
    }
    expect(await open({ MAIL_MODE: "send", TURNSTILE_SITE_KEY: "0x4AAAAAAAtestSiteKey", TURNSTILE_SECRET: "turnstile-secret-test" })).toBe(true);
    expect(await mails(on)).toEqual([]);
  });

  it("the bot check, once on, is asked for this page's own action", async () => {
    const e = makeEnv({ ...on, TURNSTILE_SITE_KEY: "0x4AAAAAAAtestSiteKey", TURNSTILE_SECRET: "turnstile-secret-test" });
    outside((u, init) => (u.href === SITEVERIFY
      ? json({ success: true, action: (JSON.parse(String(init?.body)) as { response: string }).response, hostname: "app.warriorschoice.org", challenge_ts: new Date().toISOString() }) : undefined));
    const b = new Browser(e);
    expect((await b.post("/api/member/signup/start", { email: SAM })).status).not.toBe(200);
    expect((await b.post("/api/member/signup/start", { email: SAM, botToken: "join" })).status).not.toBe(200);
    expect(await mails(e)).toEqual([]);
    expect((await b.post("/api/member/signup/start", { email: SAM, botToken: "signup" })).status).toBe(200);
    expect(await mails(e)).toHaveLength(1);
  });
});

describe("asking for a code", () => {
  it("answers the same for a new address, one with an account and one with an invitation, and says who has an account to no one", async () => {
    world();
    await createInvite(on, { contactId: CONTACT_A, email: "ann@example.org", source: "staff" });
    const owner = new Browser(on), code = (await createInvite(on, { contactId: CONTACT_B, email: "bo@example.org", source: "staff" }))!;
    expect((await owner.post("/api/member/join", { email: "bo@example.org", code, password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
    const answers = [];
    for (const email of ["nobody@example.org", "ann@example.org", "bo@example.org"]) {
      const r = await new Browser(on).go("/api/member/signup/start", { method: "POST", body: { email } });
      answers.push([r.status, await r.text(), (r.headers.get("set-cookie") ?? "").replace(/=[^;]+/, "=x")]);
    }
    expect(new Set(answers.map((x) => JSON.stringify(x))).size).toBe(1);
    const sent = await mails(on);
    expect(sent.find((m) => m.to === "nobody@example.org")!.text).toMatch(/Your code: \d{6}/);
    expect(sent.find((m) => m.to === "ann@example.org")!.text).toMatch(/Your code: \d{6}/);
    // The owner of an account gets a note on how to sign in, and no code.
    const bo = sent.find((m) => m.to === "bo@example.org")!;
    expect(bo.text).toContain("/member/signin");
    expect(bo.text).not.toMatch(/\d{6}/);
    for (const m of sent) expect(m.subject + m.text).not.toMatch(/Resiliency|service dog|volunteer|donor/i);
  });

  it("takes an email address and nothing that names a record", async () => {
    const seen = world();
    const b = new Browser(on);
    for (const email of [undefined, "", "sam", "sam@", "sam@example", "a b@example.org", `${"x".repeat(80)}@example.org`, "<b>@example.org", 7, { a: 1 }])
      expect(await b.post("/api/member/signup/start", { email }), JSON.stringify(email)).toEqual({ status: 400, body: { error: "bad_email" } });
    expect((await b.go(`/api/member/signup/start?contact=${CONTACT_A}`, { method: "POST", body: { email: SAM } })).status).toBe(400);
    expect((await b.go(`/api/member/signup?email=${SAM}`)).status).toBe(400);
    expect((await b.go("/api/member/signup/start", { method: "POST", body: { email: SAM }, write: false })).status).toBe(403);
    expect(await mails(on)).toEqual([]);
    expect(seen).toEqual([]);
  });

  it("one address can be sent only so many codes, from anywhere", async () => {
    world();
    let refused = 0;
    for (let i = 0; i < 14; i++) if ((await new Browser(on, APP, `198.51.100.${i + 1}`).post("/api/member/signup/start", { email: SAM })).status === 429) refused++;
    expect(refused).toBeGreaterThanOrEqual(5);
    expect((await mails(on)).length).toBeLessThanOrEqual(9);
  });
});

describe("finishing an account", () => {
  it("a new person: Salesforce makes the record, the photo is saved on it, and they're signed in", async () => {
    const seen = world();
    const { b, code } = await started();
    expect(await b.post("/api/member/signup/finish", form(code, { first: "  Sam ", last: "O'Sample" }))).toEqual({ status: 200, body: { next: "home" } });
    expect(placed(seen)).toEqual([{ email: SAM, first: "Sam", last: "O'Sample" }]);
    expect(photos(seen)).toEqual([NEW_ID]);
    expect((await b.go("/api/member/session")).status).toBe(200);
    expect(await rows("SELECT contact_id, notice_version FROM members")).toEqual([{ contact_id: NEW_ID, notice_version: NOTICE_VERSION }]);
    expect((await audit()).filter((a) => a.action === "member.join")).toEqual([{ action: "member.join", record_id: NEW_ID, outcome: "ok", detail: "signed up, new" }]);
    // Nothing readable about them stays here, and the code is used up.
    const kept = JSON.stringify([await rows("SELECT * FROM members"), await rows("SELECT * FROM member_invites"), await rows("SELECT * FROM audit_log"), await rows("SELECT * FROM member_codes")]);
    expect(kept).not.toMatch(/sam@|O'Sample|leak/);
    expect((await new Browser(on).post("/api/member/signup/finish", form(code))).body).toEqual({ error: "code_expired" });
    // They sign in like anyone else.
    const again = new Browser(on, APP, "198.51.100.9");
    expect((await again.post("/api/member/signin", { email: SAM, password: GOOD_PW })).body).toEqual({ next: "code" });
  });

  it("someone WCF already knows, in no program: their own record", async () => {
    world();
    place = () => json({ result: "matched", reason: null, contactId: CONTACT_A });
    const { b, code } = await started();
    // Their page was open since before a notice changed: they are asked about the new one.
    expect((await b.post("/api/member/signup/finish", form(code, { notices: "2026-01-01" }))).body).toEqual({ next: "home" });
    expect(await (await b.go("/api/member/session")).json()).toMatchObject({ noticesChanged: true });
    expect((await audit()).find((a) => a.action === "member.join")).toMatchObject({ record_id: CONTACT_A, detail: "signed up, matched" });
  });

  it("anything unsure waits for staff: no account, no photo, no reason given, and staff see the name that was typed", async () => {
    const seen = world();
    for (const [i, reason] of ["same_email", "has_records", "other_name"].entries()) {
      place = () => json({ result: "review", reason, contactId: i === 0 ? CONTACT_A : i === 1 ? CONTACT_B : NEW_ID });
      const { b, code } = await started(on, `p${i}@example.org`);
      const r = await b.post("/api/member/signup/finish", form(code, { first: "Maria" }));
      expect(r).toEqual({ status: 200, body: { next: "review" } });
      expect((await b.go("/api/member/session")).status).toBe(401);
      // A second try adds nothing to the staff list, and doesn't ask Salesforce again.
      const again = await started(on, `p${i}@example.org`);
      expect((await again.b.post("/api/member/signup/finish", form(again.code, { first: "Maria" }))).body).toEqual({ next: "review" });
    }
    expect(placed(seen)).toHaveLength(3);
    expect(photos(seen)).toEqual([]);
    expect(await rows("SELECT * FROM members")).toEqual([]);
    expect(JSON.stringify(await rows("SELECT * FROM member_invites"))).not.toMatch(/Maria|O'Sample|example/);
    expect((await audit()).filter((a) => a.action === "account.review").map((a) => [a.record_id, a.detail])).toEqual([[CONTACT_A, "same_email"], [CONTACT_B, "has_records"], [NEW_ID, "other_name"]]);

    const cookie = await staff();
    const list = await (await call(on, `${APP}/api/accounts/review`, { cookie })).json<{ count: number; signups: number; rows: ReviewRow[] }>();
    expect([list.count, list.signups]).toEqual([3, 3]);
    expect(list.rows[0]).toMatchObject({ personId: CONTACT_A, reason: "same_email", from: "signup", typedName: "Maria O'Sample", name: "Ann Example" });
    // Settled: the typed name is erased.
    expect((await call(on, `${APP}/api/accounts/review/${list.rows[0].id}/close`, { method: "POST", write: true, cookie })).status).toBe(200);
    expect(await rows("SELECT typed_name_enc FROM member_invites WHERE status = 'closed'")).toEqual([{ typed_name_enc: null }]);
  });

  it("any staff member can approve one: they see the typed name, the person gets a code, and the account opens that record", async () => {
    world();
    place = () => json({ result: "review", reason: "other_name", contactId: CONTACT_A });
    const { b, code } = await started();
    expect((await b.post("/api/member/signup/finish", form(code, { first: "Annie" }))).body).toEqual({ next: "review" });
    const cookie = await staff();
    const account = async (id: string) => (await (await call(on, `${APP}/api/person/${id}`, { cookie })).json<{ account: AccountStatus }>()).account;
    expect(await account(CONTACT_A)).toMatchObject({ state: "review", reason: "other_name", from: "signup", typedName: "Annie O'Sample" });

    expect((await call(on, `${APP}/api/accounts/invite/${CONTACT_A}`, { method: "POST", write: true, cookie, body: JSON.stringify({ confirm: true }) })).status).toBe(200);
    expect(await account(CONTACT_A)).toMatchObject({ state: "invited", from: null, typedName: null });
    expect((await audit()).find((a) => a.action === "account.invite")).toMatchObject({ record_id: CONTACT_A, outcome: "ok", detail: "approved, confirmed" });
    expect((await b.post("/api/member/join", { email: SAM, code: await lastCode(on, SAM), password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
    expect(await rows("SELECT contact_id FROM members")).toEqual([{ contact_id: CONTACT_A }]);
  });

  it("someone else at the same address: inviting them from their own record takes the sign-up off the list, and only that", async () => {
    world();
    place = () => json({ result: "review", reason: "other_name", contactId: CONTACT_A });
    const { b, code } = await started();
    await b.post("/api/member/signup/finish", form(code));
    const other = await started(on, "else@example.org");
    await other.b.post("/api/member/signup/finish", form(other.code));
    const cookie = await staff();
    // Staff added Sam in Salesforce as a new Contact, at the address Ann's record has too.
    expect((await call(on, `${APP}/api/accounts/invite/${NEW_ID}`, { method: "POST", write: true, cookie, body: JSON.stringify({ confirm: true }) })).status).toBe(200);
    expect(await rows("SELECT contact_id, status FROM member_invites ORDER BY status")).toEqual([
      { contact_id: CONTACT_A, status: "closed" }, { contact_id: CONTACT_A, status: "review" }, { contact_id: NEW_ID, status: "sent" }]);
    expect((await audit()).find((a) => a.action === "account.invite")).toMatchObject({ record_id: NEW_ID, detail: "confirmed" });
  });

  it("a record that already has an account is never opened twice", async () => {
    world();
    const owner = new Browser(on), inv = (await createInvite(on, { contactId: CONTACT_A, email: "ann@example.org", source: "staff" }))!;
    expect((await owner.post("/api/member/join", { email: "ann@example.org", code: inv, password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
    place = () => json({ result: "matched", reason: null, contactId: CONTACT_A });
    const { b, code } = await started();
    expect((await b.post("/api/member/signup/finish", form(code))).body).toEqual({ next: "review" });
    expect(await rows("SELECT contact_id FROM members")).toEqual([{ contact_id: CONTACT_A }]);
    expect((await audit()).find((a) => a.action === "account.review")).toMatchObject({ record_id: CONTACT_A, detail: "has_account" });
    // The address of an account: with its code in hand, it's their own address, so the page may say so.
    const o = new Browser(on);
    expect((await o.post("/api/member/signup/start", { email: "ann@example.org" })).status).toBe(200);
    expect(await rows("SELECT COUNT(*) AS n FROM members")).toEqual([{ n: 1 }]);
  });

  it("an invited address opens the invited record only when the name is theirs", async () => {
    const seen = world();
    await createInvite(on, { contactId: CONTACT_A, email: SAM, source: "staff" });
    place = (b) => (b.invited === CONTACT_A && b.first === "Ann" ? json({ result: "matched", reason: null, contactId: CONTACT_A }) : json({ result: "review", reason: "other_name", contactId: CONTACT_A }));
    // Someone who shares the address signs up as themselves: Ann's record stays shut.
    const maria = await started();
    expect((await maria.b.post("/api/member/signup/finish", form(maria.code, { first: "Maria" }))).body).toEqual({ next: "review" });
    expect(await rows("SELECT * FROM members")).toEqual([]);
    // Ann, on the same address, gets in.
    const ann = await started();
    expect((await ann.b.post("/api/member/signup/finish", form(ann.code, { first: "Ann" }))).body).toEqual({ next: "home" });
    expect(await rows("SELECT contact_id FROM members")).toEqual([{ contact_id: CONTACT_A }]);
    expect(placed(seen).map((p) => [p.first, p.invited])).toEqual([["Maria", CONTACT_A], ["Ann", CONTACT_A]]);
    expect((await audit()).find((a) => a.action === "member.join")).toMatchObject({ record_id: CONTACT_A, detail: "invited" });
  });

  it("while Salesforce or the photo won't save, there's no account, and the same code works again", async () => {
    world();
    const { b, code } = await started();
    for (const bad of [() => json({ error: "server_error" }, 500), () => json({ result: "new" }), () => json({ result: "new", contactId: "005WK000000TEST1AA" }), () => json({ result: "sure", contactId: NEW_ID }), () => json(null), dropped]) {
      place = bad;
      expect(await b.post("/api/member/signup/finish", form(code))).toEqual({ status: 503, body: { error: "signup_unfinished" } });
    }
    place = () => json({ result: "new", reason: null, contactId: NEW_ID });
    photo = "down";
    expect(await b.post("/api/member/signup/finish", form(code))).toEqual({ status: 503, body: { error: "photo_unsaved" } });
    expect(await rows("SELECT * FROM members")).toEqual([]);
    photo = "dropped";
    expect(await b.post("/api/member/signup/finish", form(code))).toEqual({ status: 503, body: { error: "photo_unsaved" } });
    photo = "ok";
    // Salesforce made the record the first time round; the sign-up that stopped halfway carries on with it.
    place = (x) => json({ result: "matched", reason: null, contactId: x.invited ?? NEW_ID });
    expect((await b.post("/api/member/signup/finish", form(code))).body).toEqual({ next: "home" });
    expect(await rows("SELECT contact_id FROM members")).toEqual([{ contact_id: NEW_ID }]);
  });

  it("checks every field before the code is tried, and refuses anything else sent along", async () => {
    const seen = world();
    const { b, code } = await started();
    const no = async (over: Record<string, unknown>) => (await b.post("/api/member/signup/finish", form(code, over))).body.error;
    for (const first of ["", "  ", "7up", "http://x.example", "<b>Sam</b>", "x".repeat(41), null, 5]) expect(await no({ first }), String(first)).toBe("bad_name");
    expect(await no({ last: "" })).toBe("bad_name");
    expect(await no({ accept: false })).toBe("accept_required");
    expect(await no({ code: "12345" })).toBe("bad_code");
    expect(await no({ photo: undefined })).toBe("photo_required");
    expect(await no({ photo: btoa("not a picture") })).toMatch(/bad_file|photo/);
    expect(await no({ password: "short" })).toBe("password_short");
    for (const k of ["contact", "contactId", "email", "id"]) expect(await no({ [k]: CONTACT_A }), k).toBe("bad_request");
    expect((await b.go(`/api/member/signup/finish?contact=${CONTACT_A}`, { method: "POST", body: form(code) })).status).toBe(400);
    expect((await b.go("/api/member/signup/finish", { method: "POST", body: form(code), write: false })).status).toBe(403);
    expect(placed(seen)).toEqual([]);
    // None of that used the code up, and a password from a known leak doesn't either.
    expect(await no({ password: BREACHED })).toBeTruthy();
    expect((await b.post("/api/member/signup/finish", form(code))).body).toEqual({ next: "home" });
  });

  it("the code works only in the browser that asked, ends after 5 wrong tries, and is no use anywhere else", async () => {
    const seen = world();
    const { b, code } = await started();
    expect((await new Browser(on).post("/api/member/signup/finish", form(code))).body).toEqual({ error: "code_expired" });
    expect((await b.post("/api/member/code", { code, shared: false })).status).toBe(400);
    expect((await b.post("/api/member/reset/finish", { code, password: GOOD_PW })).status).not.toBe(200);
    expect((await b.go("/api/member/session")).status).toBe(401);
    const { b: x, code: c } = await started(on, "pat@example.org");
    for (let i = 1; i <= 5; i++) expect((await x.post("/api/member/signup/finish", form(notCode(c, i)))).status).not.toBe(200);
    expect((await x.post("/api/member/signup/finish", form(c))).status).not.toBe(200);
    expect(placed(seen)).toEqual([]);
    expect(await rows("SELECT * FROM members")).toEqual([]);
  });

  it("two taps at once make one account", async () => {
    world();
    const { b, code } = await started();
    const r = await Promise.all([b.post("/api/member/signup/finish", form(code)), b.post("/api/member/signup/finish", form(code))]);
    expect(r.filter((x) => x.body.next === "home")).toHaveLength(1);
    expect(await rows("SELECT COUNT(*) AS n FROM members")).toEqual([{ n: 1 }]);
  });

  it("a shared computer isn't remembered", async () => {
    world();
    const { b, code } = await started();
    expect((await b.post("/api/member/signup/finish", form(code, { shared: true }))).body).toEqual({ next: "home" });
    expect(await rows("SELECT * FROM member_devices")).toEqual([]);
  });
});

it("a name is letters and what names have in them", () => {
  for (const ok of ["Sam", "Mary Ann", "O'Brien", "O’Brien", "Smith-Jones", "José", "J.R.", "Nguyễn", "李"]) expect(personName(ok, 40), ok).toBe(ok);
  expect(personName("  Mary \n Ann ", 40)).toBe("Mary Ann");
  for (const bad of ["", " ", "-", "'x", "a1", "a@b", "a/b", "a<b", "=cmd()", "x".repeat(41), undefined, [], {}]) expect(personName(bad, 40), String(bad)).toBeNull();
});
