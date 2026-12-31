// People under a shared staff login: after "Log in with Salesforce" each one gives their last name and PIN, and what they do carries
// their name (worker/staff-profiles.ts).
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { json, outside, type Seen } from "./member-helpers";
import { pinProblem, plainName, profileWords } from "../src/lib/staff-profiles";
import { createGrant, grantsOf } from "../worker/agent-store";
import { ChatPeople, type ChatRead } from "../worker/team-chat-people";
import { isProfileId, keepPerson, keepTime, timeOf } from "../worker/staff-people";
import { findSpots, nameSpots } from "../worker/staff-names";
import { withoutOwn } from "../worker/own-record";
import type { StaffSession } from "../worker/types";
import type { ChatData, ChatSaved, ChatThread } from "../src/lib/team-chat";

const APP = "https://app.warriorschoice.org", SF = "https://example--sandbox.sandbox.my.salesforce.com", ORG = "00DWK000000TEST1AA";
const LOGIN = "005WK000000SHARE1A", OTHER_LOGIN = "005WK000000SHARE2A", OWN = "003WK000000OWNREAA", POST = "a2TWK0000000001AAA", PIN = "482915", OTHER = "730164";
const e = makeEnv({ STAFF_PROFILES: "1" });

let PAT = "", ALEX = "", superAdmin: boolean, answers: Record<string, unknown>;
/** Every Salesforce call: its address, body and headers together. */
let spoke: string[];
const holds = (userId: string, name: string) => ({ userId, name, title: null, profile: "Minimum Access", active: true, lastLogin: null, admin: false, limited: true, contactId: null, email: "x@example.org", roles: [{ name: "WCF_App_User", via: null }], tracks: ["WCF_Community_Track"], trackSettled: true });

function salesforce(): Seen[] {
  return outside((u, init) => {
    spoke.push([u.pathname, u.search, init?.body ?? "", ...[...new Headers(init?.headers)].flat()].join(" "));
    if (u.pathname.endsWith("/token")) return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${LOGIN}` });
    if (u.pathname === `/id/${ORG}/${LOGIN}`) return json({ user_id: LOGIN, organization_id: ORG, display_name: "Community Relations", active: true });
    if (u.pathname.endsWith("/wcfappaccess/v1/access")) return superAdmin ? json({ me: LOGIN, roles: [], tracks: [], people: [holds(LOGIN, "Community Relations"), holds(OTHER_LOGIN, "Resiliency"), { ...holds("005WK000000SHARE3A", "Nobody's"), roles: [], tracks: [] }], changes: [] }) : json({ error: "forbidden" }, 403);
    const at = u.pathname.split("/wcfapp/v1/")[1];
    if (at && at in answers) return json(answers[at]);
    if (at === "me") return json({ track: "community", roles: [], flags: false });
    return undefined;
  });
}
async function login(path = "/", mark = ""): Promise<{ ck: string; to: string }> {
  const go = await call(e, `${APP}/auth/login?return=${encodeURIComponent(path)}${mark && `&for=${mark}`}`);
  const state = new URL(go.headers.get("location")!).searchParams.get("state")!;
  const back = await call(e, `${APP}/auth/callback?code=ok&state=${state}`);
  return { ck: cookieFrom(back), to: back.headers.get("location")! };
}
const post = (ck: string, path: string, body: unknown, headers: Record<string, string> = {}) => call(e, `${APP}${path}`, { method: "POST", cookie: ck, write: true, body: JSON.stringify(body), headers });
const get = (ck: string, path: string, headers: Record<string, string> = {}) => call(e, `${APP}${path}`, { cookie: ck, headers });
const first = async (ck: string) => (await post(ck, "/api/profile/first", { first: "Pat", last: "Smith", pin: PIN })).json<{ next: string; page: string }>();
/** Pat (a super admin) is in and has added Alex. Gives Alex's start code. */
async function both(): Promise<{ pat: string; code: string }> {
  const { ck } = await login();
  await first(ck);
  const r = await post(ck, "/api/staff-profiles", { id: null, login: LOGIN, first: "Alex", last: "Jones", signIn: "Jones", contact: null });
  expect(r.status).toBe(200);
  await ids();
  return { pat: ck, code: (await r.json<{ start: string }>()).start };
}
async function ids() {
  const rows = (await env.DB.prepare("SELECT id, sign_in FROM staff_profiles").all<{ id: string; sign_in: string }>()).results;
  [PAT, ALEX] = ["Smith", "Jones"].map((n) => rows.find((r) => r.sign_in === n)?.id ?? "");
}
const lines = async () => (await env.DB.prepare("SELECT * FROM audit_log ORDER BY rowid").all<{ action: string; actor_name: string; sf_user_id: string; record_id: string | null; outcome: string }>()).results;

beforeEach(async () => {
  answers = {};
  spoke = [];
  superAdmin = true;
  for (const t of ["sessions", "audit_log", "throttle", "staff_pins", "staff_visits", "agent_grants", "staff_profiles", "staff_chat", "staff_chat_steps", "staff_chat_reads", "staff_time"]) await env.DB.prepare(`DELETE FROM ${t}`).run();
});
afterEach(() => vi.unstubAllGlobals());

describe("PINs", () => {
  it("refuses the ones anyone would try first", () => {
    for (const p of ["12345", "1234567", "12345a", ""]) expect(pinProblem(p)).toBe("pin_digits");
    for (const p of ["000000", "123456", "654321", "890123", "121212", "123123", "112211"]) expect(pinProblem(p)).toBe("pin_easy");
    for (const p of [PIN, OTHER, "190284"]) expect(pinProblem(p)).toBeNull();
    expect(plainName("  O\u2019Neil   Jr ")).toBe("o'neil jr");
    expect(profileWords("slow_down", 30)).toContain("30 seconds");
    expect(profileWords("slow_down", 900)).toContain("15 minutes");
  });
});

describe("the screen after Salesforce", () => {
  it("opens nothing until the person has said who they are", async () => {
    salesforce();
    const { ck, to } = await login("/people");
    expect(to).toBe("/");
    expect(await (await get(ck, "/api/session")).json()).toMatchObject({ needsProfile: true, profiles: true, user: { name: "Community Relations" } });
    for (const path of ["/api/home", "/api/team-chat/news", "/api/staff-access", "/api/staff-profiles", "/api/agents"]) {
      const r = await get(ck, path);
      expect([path, r.status, await r.json()]).toEqual([path, 401, { error: "profile_needed" }]);
    }
    // Only that page is refused. The Salesforce sign-in stays.
    expect((await get(ck, "/api/session")).status).toBe(200);
  });

  it("lets a super admin make the first profile, and tells Salesforce nothing about it", async () => {
    salesforce();
    const { ck } = await login("/people");
    expect(await (await get(ck, "/api/profile")).json()).toEqual({ login: "Community Relations", first: true, empty: true });
    expect((await first(ck)).next).toBe("/people");
    expect(await (await get(ck, "/api/session")).json()).toMatchObject({ needsProfile: false, user: { name: "Pat Smith" } });
    expect(await (await get(ck, "/api/team-chat/news")).json()).toEqual({ news: 0 });
    await ids();
    expect(isProfileId(PAT)).toBe(true);
    // Everything in the activity log from here carries the person, beside the login.
    answers["team-chat/remove"] = { ok: true };
    expect((await post(ck, `/api/team-chat/${POST}/remove`, {})).status).toBe(200);
    for (const no of ["Pat", "Smith", PAT, PIN]) expect(spoke.join("\n")).not.toContain(no);
    expect((await lines()).at(-1)).toMatchObject({ action: "team_chat.remove", actor_name: "Pat Smith", sf_user_id: LOGIN });
    // Nothing on record lets anyone read a PIN.
    expect(JSON.stringify([await env.DB.prepare("SELECT * FROM staff_pins").all(), await lines()])).not.toContain(PIN);
    // Only once.
    expect((await post(ck, "/api/profile/first", { first: "Sly", last: "Fox", pin: OTHER })).status).toBe(409);
  });

  it("makes no first profile for someone who isn't a super admin", async () => {
    salesforce();
    superAdmin = false;
    const { ck } = await login();
    expect(await (await get(ck, "/api/profile")).json()).toMatchObject({ first: false, empty: true });
    expect((await post(ck, "/api/profile/first", { first: "Sly", last: "Fox", pin: OTHER })).status).toBe(409);
    expect((await env.DB.prepare("SELECT * FROM staff_profiles").all()).results).toEqual([]);
  });

  it("picks a first profile up again when its PIN was never kept", async () => {
    salesforce();
    await keepPerson(e, null, { id: LOGIN, name: "Community Relations" }, { first: "Pat", last: "Smith", signIn: "Smith", contact: null });
    const { ck } = await login();
    expect((await post(ck, "/api/profile/first", { first: "Sly", last: "Fox", pin: OTHER })).status).toBe(409);
    expect((await post(ck, "/api/profile/first", { first: "pat", last: "smith", pin: PIN })).status).toBe(200);
  });

  it("takes a start code once, then the PIN, and never says which part was wrong", async () => {
    salesforce();
    const { code } = await both(), { ck } = await login();
    expect(code).toMatch(/^\d{8}$/);
    for (const body of [{ name: "Jones", pin: code }, { name: "Jones", pin: PIN }, { name: "Nobody", pin: PIN }, { name: "Smith", pin: OTHER }]) {
      const r = await post(ck, "/api/profile/signin", body);
      expect([r.status, await r.json()]).toEqual([403, { error: "wrong_pin" }]);
    }
    expect((await post(ck, "/api/profile/pin", { name: "Jones", secret: code, pin: "123456" })).status).toBe(400);
    expect((await post(ck, "/api/profile/pin", { name: "jones ", secret: `${code.slice(0, 4)} ${code.slice(4)}`, pin: OTHER })).status).toBe(200);
    expect(await (await get(ck, "/api/session")).json()).toMatchObject({ user: { name: "Alex Jones" } });
    const { ck: again } = await login();
    expect((await post(again, "/api/profile/pin", { name: "Jones", secret: code, pin: PIN })).status).toBe(403);
    expect((await post(again, "/api/profile/signin", { name: "JONES", pin: OTHER })).status).toBe(200);
    // Changing it with the PIN they have signs every other browser of theirs back to the PIN screen.
    expect((await post(again, "/api/profile/pin", { name: "Jones", secret: OTHER, pin: "918264" })).status).toBe(200);
    expect(await (await get(ck, "/api/home")).json()).toEqual({ error: "profile_needed" });
    expect(await (await get(again, "/api/session")).json()).toMatchObject({ user: { name: "Alex Jones" } });
  });

  it("refuses a start code that ran out", async () => {
    salesforce();
    const { code, pat } = await both(), { ck } = await login();
    await env.DB.prepare("UPDATE staff_pins SET start_expires = 1 WHERE profile_id = ?").bind(ALEX).run();
    expect((await post(ck, "/api/profile/pin", { name: "Jones", secret: code, pin: OTHER })).status).toBe(403);
    expect((await (await get(pat, "/api/staff-profiles")).json<{ people: { id: string; pin: string }[] }>()).people.map((p) => p.pin)).toEqual(["expired", "set"]);
  });

  it("slows guessing down for that name only, and the wait ends by itself", async () => {
    salesforce();
    await both();
    const { ck } = await login(), codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await post(ck, "/api/profile/signin", { name: "Smith", pin: "555123" })).status);
    expect(codes).toEqual([403, 403, 403, 403, 403, 429]);
    const right = await post(ck, "/api/profile/signin", { name: "Smith", pin: PIN });
    expect([right.status, (await right.json<{ seconds: number }>()).seconds > 0]).toEqual([429, true]);
    expect((await post(ck, "/api/profile/signin", { name: "Jones", pin: PIN })).status).toBe(403);
    await env.DB.prepare("UPDATE throttle SET next_at = 0").run();
    expect((await post(ck, "/api/profile/signin", { name: "Smith", pin: PIN })).status).toBe(200);
  });
});

describe("handing a login over", () => {
  it("switches person without a second Salesforce sign-in, and a page left open can't act as the next one", async () => {
    salesforce();
    const { pat, code } = await both();
    const hers = (await (await get(pat, "/api/session")).json<{ page: string }>()).page;
    expect((await get(pat, "/api/team-chat/news", { "X-WCF-Page": hers })).status).toBe(200);
    expect((await post(pat, "/api/profile/leave", {})).status).toBe(200);
    expect(await (await get(pat, "/api/home")).json()).toEqual({ error: "profile_needed" });
    const alex = await (await post(pat, "/api/profile/pin", { name: "Jones", secret: code, pin: OTHER })).json<{ page: string }>();
    expect(alex.page).not.toBe(hers);
    const old = await get(pat, "/api/team-chat/news", { "X-WCF-Page": hers });
    expect([old.status, await old.json()]).toEqual([401, { error: "someone_else" }]);
    expect((await get(pat, "/api/team-chat/news", { "X-WCF-Page": alex.page })).status).toBe(200);
  });

  it("brings the same person back to their page after a quiet sign-out, and anyone else to Home", async () => {
    salesforce();
    const { pat, code } = await both(), page = (await (await get(pat, "/api/session")).json<{ page: string }>()).page;
    const one = await login("/people", page), two = await login("/people", page);
    expect((await (await post(one.ck, "/api/profile/signin", { name: "Smith", pin: PIN })).json<{ next: string }>()).next).toBe("/people");
    expect((await (await post(two.ck, "/api/profile/pin", { name: "Jones", secret: code, pin: OTHER })).json<{ next: string }>()).next).toBe("/");
  });
});

describe("the super admins' page", () => {
  it("lists the people with no code, PIN or email, and is closed to everyone else", async () => {
    salesforce();
    const { pat, code } = await both(), r = await get(pat, "/api/staff-profiles"), text = await r.text();
    expect(JSON.parse(text)).toMatchObject({ on: true, logins: [{ id: LOGIN, track: "community" }, { id: OTHER_LOGIN }], people: [{ name: "Alex Jones", pin: "start" }, { name: "Pat Smith", pin: "set" }] });
    for (const no of [code, PIN, "example.org", "scrypt"]) expect(text).not.toContain(no);
    superAdmin = false;
    expect((await get(pat, "/api/staff-profiles")).status).toBe(403);
    for (const [path, body] of [["", { id: null, login: LOGIN, first: "A", last: "B", signIn: "B", contact: null }], [`/${ALEX}/start`, {}], [`/${ALEX}/active`, { active: false }]] as const) {
      expect((await post(pat, `/api/staff-profiles${path}`, body)).status).toBe(403);
    }
    expect((await env.DB.prepare("SELECT start_hash FROM staff_pins WHERE profile_id = ?").bind(ALEX).first<{ start_hash: string }>())!.start_hash).toBeTruthy();
  });

  it("says why a profile can't be saved, and takes exactly its own fields", async () => {
    salesforce();
    const { pat } = await both(), good = { id: null, login: LOGIN, first: "Sam", last: "Jones", signIn: "Jones", contact: null };
    const r = await post(pat, "/api/staff-profiles", good);
    expect([r.status, await r.json()]).toEqual([409, { error: "taken" }]);
    const why = async (b: Record<string, unknown>) => (await (await post(pat, "/api/staff-profiles", { ...good, ...b })).json<{ error?: string }>()).error;
    expect(await why({ first: "alex", signIn: "Jones A" })).toBe("same_name");
    expect(await why({ login: "005WK000000SHARE3A" })).toBe("no_login");
    expect(await why({ id: PAT, first: "Pat", last: "Smith", signIn: "Smith", contact: OWN })).toBe("own_profile");
    expect(await (await post(pat, `/api/staff-profiles/${PAT}/active`, { active: false })).json()).toEqual({ error: "own_profile" });
    // The same last name is fine under another login.
    expect((await post(pat, "/api/staff-profiles", { ...good, login: OTHER_LOGIN })).status).toBe(200);
    for (const bad of [{ ...good, extra: 1 }, { ...good, login: "x" }, { ...good, contact: "x" }, { ...good, id: 5 }]) expect((await post(pat, "/api/staff-profiles", bad)).status).toBe(400);
    expect((await post(pat, "/api/staff-profiles", { ...good, first: " " })).status).toBe(400);
  });

  it("ends what someone has open when they get a new start code or are turned off", async () => {
    salesforce();
    const { pat, code } = await both(), { ck } = await login();
    await post(ck, "/api/profile/pin", { name: "Jones", secret: code, pin: OTHER });
    const grant = { clientId: "c", clientName: "An agent", redirectHost: "localhost", sfUserId: LOGIN, sfOrgId: ORG, displayName: "x", instanceUrl: "https://sample.my.salesforce.com", accessToken: "a", refreshToken: null, scope: "dashboard.read", resource: "r" };
    await createGrant(e, { ...grant, profileId: ALEX });
    await createGrant(e, { ...grant, profileId: PAT });
    expect((await grantsOf(e, LOGIN, ALEX)).length).toBe(1);
    const fresh = await (await post(pat, `/api/staff-profiles/${ALEX}/start`, {})).json<{ start: string }>();
    expect(await (await get(ck, "/api/home")).json()).toEqual({ error: "profile_needed" });
    expect((await grantsOf(e, LOGIN)).map((g) => g.profileId)).toEqual([PAT]);
    expect((await post(ck, "/api/profile/signin", { name: "Jones", pin: OTHER })).status).toBe(403);
    expect((await post(ck, "/api/profile/pin", { name: "Jones", secret: fresh.start, pin: OTHER })).status).toBe(200);
    expect(await (await post(pat, `/api/staff-profiles/${ALEX}/active`, { active: false })).json()).toMatchObject({ person: { active: false, pin: "none" }, start: null });
    expect(await (await get(ck, "/api/home")).json()).toEqual({ error: "profile_needed" });
    expect((await post(ck, "/api/profile/signin", { name: "Jones", pin: OTHER })).status).toBe(403);
    expect((await (await post(pat, `/api/staff-profiles/${ALEX}/active`, { active: true })).json<{ start: string }>()).start).toMatch(/^\d{8}$/);
    // Every step is in the log with the person, never a code.
    const log = await lines();
    expect(log.filter((l) => l.record_id === ALEX && l.actor_name === "Pat Smith").map((l) => l.action)).toEqual(["profile.add", "profile.start_code", "profile.off", "profile.on"]);
    expect(JSON.stringify(log)).not.toContain(fresh.start);
  });

  it("shows a changed name at once", async () => {
    salesforce();
    const { pat } = await both();
    expect((await post(pat, "/api/staff-profiles", { id: PAT, login: LOGIN, first: "Pat", last: "Smythe", signIn: "Smythe", contact: null })).status).toBe(200);
    expect(await (await get(pat, "/api/session")).json()).toMatchObject({ user: { name: "Pat Smythe" } });
  });
});

describe("switched off", () => {
  it("asks nobody for a PIN", async () => {
    salesforce();
    answers["team-chat/news"] = { news: 2 };
    const off = makeEnv({ STAFF_PROFILES: "0" }), { ck } = await login();
    expect(await (await call(off, `${APP}/api/session`, { cookie: ck })).json()).toMatchObject({ needsProfile: false, profiles: false });
    expect((await call(off, `${APP}/api/team-chat/news`, { cookie: ck })).status).toBe(200);
    expect((await call(off, `${APP}/api/profile`, { cookie: ck })).status).toBe(503);
  });
});

/** Someone signed in on a login, for asking the parts below directly. */
const as = (login: string, name: string, profile: string | null): StaffSession => ({ idHash: "h", sfUserId: login, sfOrgId: ORG, displayName: name, loginName: login === LOGIN ? "Community Relations" : "Resiliency", profileId: profile, instanceUrl: SF, accessToken: "a", refreshToken: null, createdAt: 0, lastSeenAt: 0 });
const person = async (login: string, first: string, last: string, contact: string | null = null) => {
  const name = login === LOGIN ? "Community Relations" : "Resiliency", p = await keepPerson(e, null, { id: login, name }, { first, last, signIn: last, contact });
  return { p, s: as(login, p.name, p.id) };
};

describe("names on what Salesforce has under the login", () => {
  const NOTE = "a3NWK0000000001AAA", at = "2026-12-29T15:00:10.000Z", sec = Date.parse(at) / 1000;
  const line = (who: string, when: number, record: string | null, action = "thanks.note") => env.DB.prepare("INSERT INTO audit_log (at, sf_user_id, actor_name, action, record_id, outcome) VALUES (?, ?, ?, ?, ?, 'ok')").bind(when, LOGIN, who, action, record).run();
  /** What a staff page gets for one record, saved at that time. */
  async function read(row: Record<string, unknown>) {
    const body = { rows: [row] }, logins = new Map([["Community Relations", LOGIN]]);
    await nameSpots(e, findSpots(body, logins), new Set(logins.keys()));
    return body.rows[0];
  }
  it("puts the one person who fits", async () => {
    await line("Alex Jones", sec + 1, NOTE);
    await line("Pat Smith", sec + 3, "a3NWK0000000002AAA");
    expect(await read({ id: NOTE, by: "Community Relations", on: at })).toMatchObject({ by: "Alex Jones" });
    // Only a day: the record says who.
    expect(await read({ id: NOTE, doneBy: "Community Relations", doneOn: "2026-12-29" })).toMatchObject({ doneBy: "Alex Jones" });
    const log = { id: NOTE, log: ["2026-12-29 10:00 AM EST | Community Relations | Contacted: left word", "2026-12-28 9:00 AM EST | Someone Else | Opened"] };
    expect((await read(log)).log).toEqual(["2026-12-29 10:00 AM EST | Alex Jones | Contacted: left word", "2026-12-28 9:00 AM EST | Someone Else | Opened"]);
  });
  it("keeps the login's name rather than guess", async () => {
    await line("Alex Jones", sec + 1, null);
    await line("Pat Smith", sec + 3, null);
    expect(await read({ id: NOTE, by: "Community Relations", on: at })).toMatchObject({ by: "Community Relations" });
    expect(await read({ id: NOTE, by: "Community Relations", on: "2026-12-29" })).toMatchObject({ by: "Community Relations" });
    expect(await read({ id: NOTE, by: "Community Relations" })).toMatchObject({ by: "Community Relations" });
    // Opening a record isn't changing it.
    await line("Pat Smith", sec, "a3NWK0000000003AAA", "person.view");
    expect(await read({ id: "a3NWK0000000003AAA", by: "Community Relations", on: "2026-12-29" })).toMatchObject({ by: "Community Relations" });
    // Two people on one record that day, and words that only happen to be the login's name.
    await line("Alex Jones", sec, NOTE); await line("Pat Smith", sec + 600, NOTE);
    expect(await read({ id: NOTE, by: "Community Relations", on: "2026-12-29", text: "Community Relations" })).toMatchObject({ by: "Community Relations", text: "Community Relations" });
  });
  it("runs on the answers staff pages get", async () => {
    salesforce();
    const { pat } = await both();
    const who = "003WK000000PERSNAA", said = (by: string) => ({ id: "a4DWK0000000001AAA", state: "Reached", text: null, doctor: "Dr. Example", on: at, by });
    await line("Pat Smith", sec + 1, who, "doctor.call");
    answers["doctor/of"] = { personId: who, personName: "Sam Example", stop: false, doctor: null, history: [said("Community Relations"), said("Someone Else")] };
    // This page's answer has no person's Id in it: the address does.
    expect((await (await get(pat, `/api/doctor/${who}`)).json<{ history: { by: string }[] }>()).history.map((h) => h.by)).toEqual(["Pat Smith", "Someone Else"]);
  });
});

describe("feedback", () => {
  it("shows each person on a login only what they sent", async () => {
    salesforce();
    const { pat, code } = await both(), { ck } = await login();
    await post(ck, "/api/profile/pin", { name: "Jones", secret: code, pin: OTHER });
    const PATS = "a5FWK0000000001AAA", ALEXS = "a5FWK0000000002AAA", BEFORE = "a5FWK0000000003AAA", on = new Date(Date.now() - 1000).toISOString();
    const row = (id: string, text: string) => ({ id, kind: "feedback", about: null, text, state: "new", on }), all = [row(PATS, "From Pat"), row(ALEXS, "From Alex"), row(BEFORE, "Before profiles")];
    const send = async (cookie: string, id: string) => {
      answers["feedback/send"] = { admin: false, mine: all, more: 0, id };
      return (await post(cookie, "/api/feedback", { kind: "feedback", about: null, text: "x" }, { "X-WCF-Save": "press-0000000000000001" })).json<{ mine: { text: string }[] }>();
    };
    expect((await send(pat, PATS)).mine.map((x) => x.text)).toEqual(["From Pat"]);
    expect((await send(ck, ALEXS)).mine.map((x) => x.text)).toEqual(["From Alex"]);
    // Salesforce's own count is for the whole login, so a list it cut short is counted again for this person.
    answers["feedback/mine"] = { admin: false, mine: [all[0]], more: 2 };
    expect(await (await get(ck, "/api/feedback")).json()).toEqual({ admin: false, mine: [], more: 1 });
    // An admin reads who it was, not the login's name.
    answers["feedback/all"] = { show: "open", items: [{ ...all[1], member: false, by: "Community Relations" }], more: 0 };
    expect((await (await get(pat, "/api/feedback/all/open")).json<{ items: { by: string }[] }>()).items[0].by).toBe("Alex Jones");
  });
});

describe("their own record", () => {
  it("leaves them out of lists and refuses the page", () => {
    expect(withoutOwn({ rows: [{ id: "x", personId: OWN }, { id: "y", personId: "003WK000000OTHERAA" }], n: 2 }, OWN)).toEqual({ rows: [{ id: "y", personId: "003WK000000OTHERAA" }], n: 2 });
    expect(withoutOwn({ id: OWN.slice(0, 15), name: "x" }, OWN)).toBeNull();
  });
  it("never asks Salesforce for it", async () => {
    salesforce();
    const { pat, code } = await both(), { ck } = await login();
    expect((await post(pat, "/api/staff-profiles", { id: ALEX, login: LOGIN, first: "Alex", last: "Jones", signIn: "Jones", contact: OWN })).status).toBe(200);
    await post(ck, "/api/profile/pin", { name: "Jones", secret: code, pin: OTHER });
    spoke = [];
    expect((await get(ck, `/api/person/${OWN}`)).status).toBe(403);
    expect(spoke.join("\n")).not.toContain(OWN.slice(0, 15));
  });
});

describe("Team chat", () => {
  const said = (over: Partial<ChatThread> = {}): ChatThread => ({ id: POST, who: "Community Relations", mine: true, text: "Hello", at: new Date(Date.now() - 1000).toISOString(), to: "community", personId: null, person: null, removed: false, lastOn: "2026-12-29T15:00:00.000Z", tasks: [], answers: [], answered: 0, ...over });
  const page = (threads: ChatThread[], over: Partial<ChatRead> = {}): ChatRead => ({ asOf: "", people: [], track: "community", threads, tasks: [], total: threads.length, waiting: 0, news: 0, boardNews: 0, ...over });

  it("keeps a message to one person between two people on the same login", async () => {
    const pat = await person(LOGIN, "Pat", "Smith"), alex = await person(LOGIN, "Alex", "Jones"), kim = await person(LOGIN, "Kim", "Brown"), lee = await person(OTHER_LOGIN, "Lee", "Green");
    const P = await ChatPeople.open(e, pat.s), way = (await P.send("person", alex.p.id, "community"))!;
    // Salesforce can't have it "to" the login that wrote it.
    expect(way).toMatchObject({ to: "community", person: null, quiet: true, for: { name: "Alex Jones" } });
    expect(await P.send("person", pat.p.id, "community")).toBeNull();
    const t = said();
    // Before it is marked, nobody is shown it.
    expect(await (await ChatPeople.open(e, kim.s)).threads([t], "community")).toEqual([]);
    await P.wrote(t, "post", "Hello", way.for);
    const seen = async (s: StaffSession, track: "community" | null, mine = true) => (await (await ChatPeople.open(e, s)).threads([{ ...t, mine }], track)).map((x) => [x.who, x.mine, x.to, x.person]);
    expect(await seen(pat.s, "community")).toEqual([["Pat Smith", true, "person", "Alex Jones"]]);
    expect(await seen(alex.s, "community")).toEqual([["Pat Smith", false, "person", "Alex Jones"]]);
    expect([await seen(kim.s, "community"), await seen(lee.s, null, false), await seen(as(OTHER_LOGIN, "Resiliency", null), null, false)]).toEqual([[], [], []]);
    // For Salesforce it is one to the whole track. Here it is an individual message, and only on that tab.
    const tab = async (s: StaffSession, show: "people" | "groups") => (await (await ChatPeople.open(e, s)).page(page([t]), show, 50, [])).total;
    expect([await tab(alex.s, "people"), await tab(alex.s, "groups"), await tab(kim.s, "people"), await tab(kim.s, "groups")]).toEqual([1, 0, 0, 0]);
    const news = async (s: StaffSession, track: "community" | null) => (await (await ChatPeople.open(e, s)).news(track)).people;
    expect([await news(pat.s, "community"), await news(alex.s, "community"), await news(kim.s, "community"), await news(lee.s, null)]).toEqual([0, 1, 0, 0]);
    await (await ChatPeople.open(e, alex.s)).read(new Date().toISOString(), "groups");
    expect(await news(alex.s, "community"), "reading the other tab isn't reading this one").toBe(1);
    await (await ChatPeople.open(e, alex.s)).read(new Date().toISOString(), "people");
    expect(await news(alex.s, "community")).toBe(0);
    for (const [who, own, ok] of [[pat, true, true], [alex, true, false], [alex, false, true], [kim, false, false]] as const) expect(await (await ChatPeople.open(e, who.s)).may(POST, own, "community")).toBe(ok);
  });

  it("sends one to somebody on another login there, for that person only, and counts what waits by person", async () => {
    const pat = await person(LOGIN, "Pat", "Smith"), lee = await person(OTHER_LOGIN, "Lee", "Green"), max = await person(OTHER_LOGIN, "Max", "White");
    const P = await ChatPeople.open(e, pat.s), way = (await P.send("person", lee.p.id, "community"))!;
    expect(way).toMatchObject({ to: "person", person: OTHER_LOGIN, quiet: false });
    const task = { id: POST, who: "Community Relations", mine: true, text: "Hello", at: "2026-12-29T15:00:00.000Z", due: null, doneOn: null, doneBy: null, steps: [] }, t = said({ to: "person", personId: OTHER_LOGIN, person: "Resiliency", tasks: [task] });
    await P.wrote(t, "post", "Hello", way.for);
    const theirs = { ...t, mine: false, tasks: [{ ...task, mine: false }] }, raw = page([theirs], { track: "resiliency", tasks: [POST], total: 1, waiting: 1, people: [{ id: LOGIN, name: "Community Relations", track: "community" }] });
    const got = async (s: StaffSession) => (await ChatPeople.open(e, s)).page(raw, "me", 50, []);
    expect(await got(lee.s)).toMatchObject({ total: 1, waiting: 1, tasks: [POST], threads: [{ who: "Pat Smith" }], people: [{ id: max.p.id }, { id: pat.p.id, name: "Pat Smith", track: "community" }] });
    expect(await got(max.s)).toMatchObject({ total: 0, waiting: 0, tasks: [], threads: [] });
    expect((await (await ChatPeople.open(e, max.s)).page({ ...raw, tasks: [] }, "people", 50, [])).waiting).toBe(0);
    expect(await (await ChatPeople.open(e, lee.s)).asks([{ id: POST }], "resiliency")).toEqual([{ id: POST, asker: "Pat Smith", toOne: true }]);
    expect(await (await ChatPeople.open(e, max.s)).asks([{ id: POST }], "resiliency")).toEqual([]);
    // Who checked it off, by name.
    const at = new Date().toISOString(), done = { ...theirs, tasks: [{ ...task, mine: false, doneOn: at, doneBy: "Resiliency", steps: [{ who: "Resiliency", at, done: true }] }] };
    const L = await ChatPeople.open(e, lee.s);
    await L.checked(done, POST, true);
    expect((await L.threads([done], "resiliency"))[0].tasks[0]).toMatchObject({ doneBy: "Lee Green", steps: [{ who: "Lee Green" }] });
  });

  it("goes on from the one time there was for both tabs", async () => {
    const pat = await person(LOGIN, "Pat", "Smith"), lee = await person(OTHER_LOGIN, "Lee", "Green"), t = said({ at: "2026-12-29T15:00:00.000Z" });
    await (await ChatPeople.open(e, lee.s)).wrote(said({ mine: true }), "post", "Hello", pat.p);
    await env.DB.prepare("INSERT INTO staff_chat_reads (profile_id, board_at, rest_at) VALUES (?, ?, ?)").bind(pat.p.id, t.at, new Date().toISOString()).run();
    expect(await (await ChatPeople.open(e, pat.s)).news("community")).toEqual({ board: 0, people: 0, groups: 0 });
  });

  it("takes a private message back when the app can't keep whom it is for", async () => {
    salesforce();
    const { pat } = await both();
    answers["team-chat/post"] = { thread: { ...said(), answered: 0 }, tell: ["x@example.org"] };
    answers["team-chat/remove"] = { ok: true };
    await env.DB.prepare("ALTER TABLE staff_chat RENAME TO staff_chat_away").run();
    const send = () => post(pat, "/api/team-chat", { to: "person", person: ALEX, text: "Hello", todo: false, due: null }, { "X-WCF-Save": "press-0000000000000001" });
    try {
      expect((await send()).status).toBeGreaterThanOrEqual(500);
    } finally {
      await env.DB.prepare("ALTER TABLE staff_chat_away RENAME TO staff_chat").run();
    }
    expect(spoke.some((x) => x.includes("team-chat/remove") && x.includes(POST))).toBe(true);
    expect(await (await send()).json()).toMatchObject({ told: null, thread: { who: "Pat Smith", to: "person", person: "Alex Jones" } });
    expect(spoke.join("\n")).not.toContain("Alex");
  });
});

describe("My time", () => {
  it("is each person's own on a shared login", async () => {
    const pat = await person(LOGIN, "Pat", "Smith"), OLD = "a0TWK0000000001AAA", NEW = "a0TWK0000000002AAA";
    // From before there were profiles: theirs while they are alone on the login.
    expect([...(await timeOf(e, pat.s, [OLD])).values()]).toEqual([true]);
    const alex = await person(LOGIN, "Alex", "Jones");
    await keepTime(e, alex.s, NEW);
    expect([...(await timeOf(e, pat.s, [OLD, NEW])).values()]).toEqual([false, false]);
    expect([...(await timeOf(e, alex.s, [OLD, NEW])).values()]).toEqual([false, true]);
  });
});

describe("sample data", () => {
  it("runs the whole way on made-up people", async () => {
    const m = makeEnv({ STAFF_PROFILES: "1", DEV_MOCK: "1" }), at = "http://localhost:5173";
    const ck = cookieFrom(await call(m, `${at}/auth/login?return=/`));
    expect(await (await call(m, `${at}/api/profile`, { cookie: ck })).json()).toEqual({ login: "Sample Staff", first: true, empty: true });
    const write = (path: string, body: unknown) => call(m, `${at}${path}`, { method: "POST", cookie: ck, write: true, body: JSON.stringify(body) });
    expect((await write("/api/profile/first", { first: "Sample", last: "Staff", pin: PIN })).status).toBe(200);
    expect((await call(m, `${at}/api/home`, { cookie: ck })).status).toBe(200);
    const all = await (await call(m, `${at}/api/staff-profiles`, { cookie: ck })).json<{ logins: { id: string }[]; people: { id: string; name: string; me: boolean; login: string }[] }>();
    expect(all.people.map((p) => [p.name, p.me])).toEqual([["Sample Staff", true]]);
    // Two people on one made-up login: the chat and the time log tell them apart.
    const added = await (await write("/api/staff-profiles", { id: null, login: all.people[0].login, first: "Robin", last: "Example", signIn: "Example", contact: null })).json<{ person: { id: string }; start: string }>();
    const sent = await (await call(m, `${at}/api/team-chat`, { method: "POST", cookie: ck, write: true, headers: { "X-WCF-Save": "press-0000000000000009" }, body: JSON.stringify({ to: "person", person: added.person.id, text: "For Robin only", todo: true, due: null }) })).json<ChatSaved>();
    expect(sent).toMatchObject({ told: null, thread: { who: "Sample Staff", mine: true, to: "person", person: "Robin Example" } });
    const entry = { workedOn: new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }), minutes: 25, activity: "Grants", program: "General", note: "" };
    expect((await write("/api/time/save", entry)).status).toBe(200);
    await write("/api/profile/leave", {});
    expect((await write("/api/profile/pin", { name: "Example", secret: added.start, pin: OTHER })).status).toBe(200);
    const mine = await (await call(m, `${at}/api/team-chat?show=me`, { cookie: ck })).json<ChatData>();
    expect(mine.threads.find((t) => t.id === sent.thread.id)).toMatchObject({ who: "Sample Staff", mine: false, tasks: [{ who: "Sample Staff" }] });
    expect((await (await call(m, `${at}/api/todo`, { cookie: ck })).json<{ items: { id: string; title: string; detail: string }[] }>()).items.find((i) => i.id === sent.thread.id)).toMatchObject({ title: "Sample Staff asked", detail: "Asked you" });
    expect((await (await call(m, `${at}/api/time`, { cookie: ck })).json<{ entries: unknown[] }>()).entries).toEqual([]);
    expect((await write(`/api/team-chat/${sent.thread.id}/remove`, {})).status).toBe(404);
  });
});
