// Inviting several people to the app at once (worker/invite-many.ts) and the daily reminder to whoever has no account yet
// (worker/invite-reminders.ts). Two promises above all: nobody gets two emails in one day, and stop means stop.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { APP, Browser, CONTACT_A, CONTACT_B, GOOD_PHOTO, GOOD_PW, SF_SERVICE, json, mails, outside, type Seen } from "./member-helpers";
import { INVITE_BATCH, REMINDERS_MOST, stopLinkToken, type InviteResult, type ToCallData } from "../src/lib/invites";
import { TODO_AREAS, type TodoData } from "../src/lib/todo";
import { forgetHeldToken } from "../worker/member-data";
import { createInvite, stopToken } from "../worker/member-store";
import { etMidnight, inviteReminders, remindersOn } from "../worker/invite-reminders";
import type { AccountStatus, Env } from "../worker/types";

const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", SF = SF_SERVICE.SF_MEMBER_URL;
const id = (n: number) => `003WK00000INV${String(n).padStart(2, "0")}AAA`;
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG, INVITE_REMINDERS: "1", ...SF_SERVICE });
/** A site that really sends: what went out, and to whom. */
let out: { to: string; subject: string; text: string }[] = [];
let mailDown: (to: string) => string | null = () => null;
const live = (over: Partial<Env> = {}): Env => ({ ...e, SF_MEMBER_URL: "https://example.my.salesforce.com", MAIL_MODE: "send", MAIL_ALLOW: "*", MAIL_FROM: "app@example.org",
  EMAIL: { send: async (m: { to: string; subject: string; text: string }) => { const code = mailDown(m.to); if (code) throw Object.assign(new Error("down"), { code }); out.push(m); } } as unknown as Env["EMAIL"], ...over });

type Person = { name: string; email: string | null; stop?: string | null; participant?: boolean; sameEmail?: number; own?: boolean; phone?: string | null };
let people: Record<string, Person> = {};
let track: string[] = [];
let allowed = true;
let reachAnswer: (() => Response) | null = null;
function salesforce(): Seen[] {
  return outside((u, init) => {
    const body = typeof init?.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) as Record<string, unknown> : {};
    if (u.pathname === "/services/oauth2/token" && u.host !== "test.salesforce.com") return json({ access_token: "svc-1", instance_url: u.origin });
    if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
    if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
    if (u.pathname.endsWith("/wcfapp/v1/invites/check")) {
      if (!allowed) return json({ error: "forbidden" }, 403);
      return json({ people: (body.ids as string[]).flatMap((x) => { const p = people[x]; return p ? [p.own ? { id: x, own: true } : { id: x, own: false, name: p.name, email: p.email, stop: p.stop ?? null, participant: p.participant ?? true, sameEmail: p.sameEmail ?? 1 }] : []; }) });
    }
    if (u.pathname.endsWith("/wcfapp/v1/invites/who")) {
      if (!allowed) return json({ error: "forbidden" }, 403);
      return json({ people: (body.ids as string[]).flatMap((x) => (people[x] ? [{ id: x, name: people[x].name, phone: people[x].phone ?? null, stop: people[x].stop === "do_not_contact", email: "leak@example.org" }] : [])) });
    }
    if (u.pathname.endsWith("/wcfmember/v1/invited")) {
      if (reachAnswer) return reachAnswer();
      return json({ people: (body.contacts as string[]).flatMap((x) => (people[x] ? [{ contactId: x, email: people[x].stop ? null : people[x].email, stop: people[x].stop ?? null }] : [])) });
    }
    if (u.pathname.endsWith("/wcfapp/v1/person")) {
      const x = u.searchParams.get("id") ?? "", p = people[x];
      return p ? json({ person: { id: x, name: p.name, email: p.email }, tracks: [], outreach: [] }) : json({ error: "not_found" }, 404);
    }
    if (u.pathname.endsWith("/wcfapp/v1/todo/list")) return json({ tracks: track, areas: {}, failed: [], store: false });
    if (u.pathname.endsWith("/wcfapp/v1/me")) return json({ track: track[0] ?? null, roles: [], flags: false });
    if (u.pathname.endsWith("/wcfapp/v1/work")) return json({ asOf: "x", items: [] });
    if (u.pathname.endsWith("/wcfapphandler/v1/due")) return json({ records: [] });
    return undefined;
  });
}
async function staff(en: Env = e): Promise<string> {
  const login = await call(en, `${APP}/auth/login`);
  return cookieFrom(await call(en, `${APP}/auth/callback?code=abc&state=${new URL(login.headers.get("location")!).searchParams.get("state")!}`));
}
const post = (cookie: string, path: string, body: unknown, en: Env = e) => call(en, `${APP}/api/accounts/${path}`, { method: "POST", write: true, cookie, body: JSON.stringify(body) });
const invite = async (cookie: string, ids: string[], en: Env = e) => (await (await post(cookie, "invite-many", { people: ids }, en)).json<{ results: InviteResult[] }>()).results.map((r) => r.said);
const rows = async (what = "contact_id, status, reason") => (await env.DB.prepare(`SELECT ${what} FROM member_invites ORDER BY created_at, contact_id`).all<Record<string, unknown>>()).results;
const log = async (action: string) => (await env.DB.prepare("SELECT actor_name, record_id, outcome, detail FROM audit_log WHERE action = ? ORDER BY rowid").bind(action).all<Record<string, unknown>>()).results;
const codeOf = (m: { text: string }) => /Your code: (\d{6})/.exec(m.text)?.[1];
const stopOf = (m: { text: string }) => stopLinkToken(/\/stop-reminders(#\S+)/.exec(m.text)?.[1] ?? "");
/** 11 AM Eastern on the day of the launch, and that many days and hours later. */
const JAN4 = Date.parse("2027-01-04T16:00:00Z"), DAY = 86_400_000, HOUR = 3_600_000;
const at = (ms: number) => vi.useFakeTimers({ now: ms, toFake: ["Date"] });
const minute = (en: Env) => inviteReminders(en);

beforeEach(async () => {
  for (const t of ["members", "member_sessions", "member_devices", "member_codes", "member_invites", "throttle", "outbox", "app_state", "audit_log", "sessions"]) await env.DB.exec(`DELETE FROM ${t}`);
  people = { [CONTACT_A]: { name: "Ann Example", email: "Ann@Example.org", phone: "(555) 010-0001" }, [CONTACT_B]: { name: "Bo Example", email: "bo@example.org" } };
  track = []; allowed = true; reachAnswer = null; out = []; mailDown = () => null;
  forgetHeldToken();
  salesforce();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("inviting several people at once", () => {
  it("sends each person one invitation at the address Salesforce holds, and none to anyone who has one", async () => {
    const en = live(), cookie = await staff(en);
    expect(await invite(cookie, [CONTACT_A, CONTACT_B], en)).toEqual(["sent", "sent"]);
    expect(out.map((m) => [m.to, m.subject])).toEqual([["ann@example.org", "Set up your Warriors Choice Foundation account"], ["bo@example.org", "Set up your Warriors Choice Foundation account"]]);
    // Every one has the emergency numbers, and none names a program.
    for (const m of out) { expect(m.text).toMatch(/988[\s\S]*838255[\s\S]*911/); expect(m.subject + m.text).not.toMatch(/resiliency|assessment|ptsd|service dog/i); }
    expect(await invite(cookie, [CONTACT_A, CONTACT_B], en)).toEqual(["already_invited", "already_invited"]);
    expect(out).toHaveLength(2);
    expect(await log("account.invite")).toEqual([CONTACT_A, CONTACT_B].map((x) => ({ actor_name: "Pat Staff", record_id: x, outcome: "ok", detail: "several at once" })));
    expect(JSON.stringify((await env.DB.prepare("SELECT * FROM audit_log").all()).results)).not.toMatch(/@|Ann Example/);
    // The code in it opens that person's account, and then there is nothing left to invite.
    expect((await new Browser(en).post("/api/member/join", { email: "ann@example.org", code: codeOf(out[0]), password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
    expect(await invite(cookie, [CONTACT_A], en)).toEqual(["has_account"]);
  });

  it("two staff members pressing at the same moment send one email", async () => {
    const en = live(), [one, two] = [await staff(en), await staff(en)];
    const said = (await Promise.all([invite(one, [CONTACT_A], en), invite(two, [CONTACT_A], en)])).flat().sort();
    expect(said).toEqual(["already_invited", "sent"]);
    expect(out).toHaveLength(1);
  });

  it("says why for everyone it passes over, and emails none of them", async () => {
    const en = live({ MAIL_ALLOW: "ann@example.org" }), cookie = await staff(en);
    people = {
      [id(1)]: { name: "Di", email: "di@example.org", stop: "do_not_contact" }, [id(2)]: { name: "Ed", email: "ed@example.org", stop: "email_opt_out" },
      [id(3)]: { name: "Flo", email: null }, [id(4)]: { name: "Gus", email: "gus@example.org", sameEmail: 2 }, [id(5)]: { name: "Hal", email: "hal@example.org", participant: false },
      [id(6)]: { name: "Me", email: "me@example.org", own: true }, [id(7)]: { name: "Ivy", email: "ivy@example.org" }, [id(9)]: { name: "Odd", email: "odd@example.org", stop: "something new" },
      [CONTACT_A]: { name: "Ann Example", email: "ann@example.org" },
    };
    expect(await invite(cookie, [id(1), id(2), id(3), id(4), id(5)], en)).toEqual(["do_not_contact", "email_opt_out", "no_email", "same_email", "not_participant"]);
    // Ivy's address isn't one this site can email yet: no invitation is made, so nobody thinks Ivy has one.
    expect(await invite(cookie, [id(6), id(7), id(8), id(9), CONTACT_A], en)).toEqual(["own_record", "not_yet", "not_found", "do_not_contact", "sent"]);
    expect(out.map((m) => m.to)).toEqual(["ann@example.org"]);
    expect(await rows()).toEqual([{ contact_id: CONTACT_A, status: "sent", reason: null }]);
    // An address that is another person's here.
    people[id(1)] = { name: "Al", email: "ann@example.org" };
    expect(await invite(cookie, [id(1)], en)).toEqual(["email_in_use"]);
  });

  it("where everyone is made up, the invitation is held; anywhere else a held email is no invitation", async () => {
    expect(await invite(await staff(), [CONTACT_A])).toEqual(["held"]);
    expect((await mails(e)).map((m) => m.to)).toEqual(["ann@example.org"]);
    const off = live({ MAIL_MODE: "outbox" });
    expect(await invite(await staff(off), [CONTACT_B], off)).toEqual(["not_yet"]);
  });

  it("an email that didn't go out can be sent again, and one that may have gone keeps its code working", async () => {
    const en = live(), cookie = await staff(en);
    mailDown = () => "E_DOWN";
    expect(await invite(cookie, [CONTACT_A], en)).toEqual(["email_failed"]);
    expect(await rows()).toEqual([{ contact_id: CONTACT_A, status: "review", reason: "email_failed" }]);
    mailDown = () => null;
    expect(await invite(cookie, [CONTACT_A], en)).toEqual(["sent"]);
    expect((await rows("status")).map((r) => r.status).sort()).toEqual(["closed", "sent"]);
    mailDown = () => "unsure";
    expect(await invite(cookie, [CONTACT_B], en)).toEqual(["unsure"]);
    expect((await rows()).find((r) => r.contact_id === CONTACT_B)).toMatchObject({ status: "sent" });
    expect(await invite(cookie, [CONTACT_B], en)).toEqual(["already_invited"]);
  });

  it("takes a few record Ids and nothing else, from someone Salesforce lets do it", async () => {
    const cookie = await staff(), many = Array.from({ length: INVITE_BATCH + 1 }, (_, i) => id(i));
    for (const bad of [{}, { people: [] }, { people: "x" }, { people: ["nope"] }, { people: [CONTACT_A, CONTACT_A] }, { people: many }, { people: [CONTACT_A], email: "x@example.org" }, { people: [5] }])
      expect((await post(cookie, "invite-many", bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await call(e, `${APP}/api/accounts/invite-many`, { method: "POST", cookie, body: JSON.stringify({ people: [CONTACT_A] }) })).status).toBe(403);
    allowed = false;
    expect((await post(cookie, "invite-many", { people: [CONTACT_A] })).status).toBe(403);
    expect(await rows()).toEqual([]);
  });
});

describe("the daily reminder", () => {
  /** Ann and Bo, invited on January 4 at 11 AM Eastern. */
  async function invited(en: Env) {
    at(JAN4);
    await createInvite(en, { contactId: CONTACT_A, email: "ann@example.org", source: "staff" });
    await createInvite(en, { contactId: CONTACT_B, email: "bo@example.org", source: "form" });
  }

  it("goes once a day from 10 AM Eastern, never on the day of the invitation, with a code that works", async () => {
    const en = live();
    await invited(en);
    at(JAN4 + 5 * HOUR);
    expect(await minute(en)).toEqual({ sent: 0 });
    at(JAN4 + DAY - 61 * 60_000);
    expect(await minute(en)).toBeNull();            // 9:59 AM
    at(JAN4 + DAY - HOUR);
    expect(await minute(en)).toEqual({ sent: 2 });  // 10 AM
    for (const h of [0, 0.1, 6.9]) { at(JAN4 + DAY + h * HOUR); expect(await minute(en)).toEqual({ sent: 0 }); }
    at(JAN4 + DAY + 7 * HOUR);
    expect(await minute(en)).toBeNull();            // 6 PM
    expect(out.map((m) => m.to).sort()).toEqual(["ann@example.org", "bo@example.org"]);
    const [m] = out;
    expect(m.subject).toBe("Reminder: set up your Warriors Choice Foundation account");
    expect(m.text).toMatch(/988[\s\S]*838255[\s\S]*911/);
    expect(m.subject + m.text).not.toMatch(/resiliency|assessment|ptsd|service dog|Pat Staff/i);
    at(JAN4 + 2 * DAY);
    expect(await minute(en)).toEqual({ sent: 2 });
    expect(await log("account.reminder")).toHaveLength(4);
    expect((await log("account.reminder"))[0]).toMatchObject({ actor_name: "Daily reminder", outcome: "ok", detail: "sent" });
    // Yesterday's email still opens the account.
    const ann = out.filter((x) => x.to === "ann@example.org");
    expect(codeOf(ann[0])).toBe(codeOf(ann[1]));
    expect((await new Browser(en).post("/api/member/join", { email: "ann@example.org", code: codeOf(ann[0]), password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
    // Ann has an account now: only Bo is left.
    out = [];
    at(JAN4 + 3 * DAY);
    expect(await minute(en)).toEqual({ sent: 1 });
    expect(out.map((x) => x.to)).toEqual(["bo@example.org"]);
  });

  it("two runs at the same moment send one email each", async () => {
    const en = live();
    await invited(en);
    at(JAN4 + DAY);
    const both = await Promise.all([minute(en), minute(en)]);
    expect(both.map((r) => r!.sent).reduce((a, b) => a + b)).toBe(2);
    expect(out.map((m) => m.to).sort()).toEqual(["ann@example.org", "bo@example.org"]);
  });

  it("whoever asked for the code again today has today's email already", async () => {
    const en = live();
    await invited(en);
    at(JAN4 + DAY - 3 * HOUR);
    expect((await new Browser(en).post("/api/member/join/resend", { email: "ann@example.org" })).status).toBe(200);
    at(JAN4 + DAY);
    out = [];
    expect(await minute(en)).toEqual({ sent: 1 });
    expect(out.map((m) => m.to)).toEqual(["bo@example.org"]);
  });

  it(`stops after ${REMINDERS_MOST}, and then staff have the person to call`, async () => {
    const en = live();
    await invited(en);
    for (let d = 1; d <= REMINDERS_MOST + 3; d++) { at(JAN4 + d * DAY); await minute(en); }
    expect(out.filter((m) => m.to === "ann@example.org")).toHaveLength(REMINDERS_MOST);
    expect((await rows("reminders, reminders_end"))).toEqual([1, 2].map(() => ({ reminders: REMINDERS_MOST, reminders_end: "limit" })));
    const cookie = await staff(en);
    delete people[CONTACT_B];   // this staff member can't open Bo's record
    const list = await (await call(en, `${APP}/api/accounts/to-call`, { cookie })).json<ToCallData>();
    expect(list.total).toBe(2);
    expect(list.rows.find((r) => r.personId === CONTACT_A)).toEqual({ personId: CONTACT_A, name: "Ann Example", phone: "(555) 010-0001", doNotContact: false, invited: new Date(JAN4).toISOString(), last: new Date(JAN4 + REMINDERS_MOST * DAY).toISOString() });
    expect(list.rows.find((r) => r.personId === CONTACT_B)).toMatchObject({ name: null, phone: null });
    expect(JSON.stringify(list)).not.toContain("@");
    const todo = async (t: string[]) => { track = t; return (await call(en, `${APP}/api/todo`, { cookie })).json<TodoData>(); };
    expect((await todo([])).items.filter((i) => i.area === "toCall")).toEqual([expect.objectContaining({ title: "2 people to call about their app account", n: 2, href: TODO_AREAS.toCall.href })]);
    expect((await todo(["resiliency"])).areas).toContain("toCall");
    expect((await todo(["k9"])).areas).not.toContain("toCall");
    // Called: off the list, no more emails, and the invitation itself still stands.
    const said = await (await post(cookie, `reminders/${CONTACT_A}`, { do: "called" }, en)).json<{ account: AccountStatus }>();
    expect(said.account).toMatchObject({ state: "invited", reminders: { on: true, sent: REMINDERS_MOST, end: "called" } });
    expect((await (await call(en, `${APP}/api/accounts/to-call`, { cookie })).json<ToCallData>()).rows.map((r) => r.personId)).toEqual([CONTACT_B]);
    expect(await log("account.reminders")).toEqual([{ actor_name: "Pat Staff", record_id: CONTACT_A, outcome: "ok", detail: "called them" }]);
    allowed = false;
    expect((await call(en, `${APP}/api/accounts/to-call`, { cookie })).status).toBe(403);
  });

  it("stops for do not contact, an opt-out, a changed address and a record that is gone, and says which", async () => {
    const en = live();
    at(JAN4);
    const who = { do_not_contact: id(1), email_opt_out: id(2), address: id(3), gone: id(4) };
    for (const [why, x] of Object.entries(who)) {
      await createInvite(en, { contactId: x, email: `${why}@example.org`, source: "staff" });
      people[x] = { name: why, email: why === "address" ? "new@example.org" : `${why}@example.org`, stop: why === "do_not_contact" || why === "email_opt_out" ? why : null };
    }
    delete people[who.gone];
    at(JAN4 + DAY);
    expect(await minute(en)).toEqual({ sent: 0 });
    expect(out).toEqual([]);
    for (const [why, x] of Object.entries(who)) expect((await rows("contact_id, reminders_end")).find((r) => r.contact_id === x)?.reminders_end, why).toBe(why);
  });

  it("an answer it can't read never looks like people who are gone", async () => {
    const en = live();
    await invited(en);
    at(JAN4 + DAY);
    for (const bad of [() => json({ error: "server_error" }, 500), () => json({}), () => json(null), () => json({ error: "not_found" }, 404)]) {
      reachAnswer = bad;
      await expect(minute(en)).rejects.toThrow();
    }
    reachAnswer = null;
    expect(await minute(en)).toEqual({ sent: 2 });
  });

  it("counts nobody as reminded where the email would only be held, unless everyone is made up", async () => {
    const some = live({ MAIL_ALLOW: "bo@example.org" });
    await invited(some);
    at(JAN4 + DAY);
    expect(await minute(some)).toEqual({ sent: 1 });
    expect(out.map((m) => m.to)).toEqual(["bo@example.org"]);
    expect((await rows("contact_id, reminders")).find((r) => r.contact_id === CONTACT_A)?.reminders).toBe(0);
    expect(await minute(e)).toEqual({ sent: 1 });   // the sandbox: held
    expect((await mails(e)).map((m) => m.to)).toEqual(["ann@example.org"]);
  });

  it("a failed one isn't tried again that day, and doesn't keep the others waiting", async () => {
    const en = live();
    await invited(en);
    at(JAN4 + DAY);
    mailDown = (to) => (to === "ann@example.org" ? "E_BAD" : null);
    for (let i = 0; i < 4; i++) await minute(en);
    expect(out.map((m) => m.to)).toEqual(["bo@example.org"]);
    expect((await log("account.reminder")).filter((l) => l.outcome === "error")).toHaveLength(1);
  });

  it("goes a few at a time, and to nobody who is signing up by themselves", async () => {
    const en = live();
    at(JAN4);
    for (let i = 0; i < 23; i++) { people[id(i)] = { name: `P${i}`, email: `p${i}@example.org` }; await createInvite(en, { contactId: id(i), email: `p${i}@example.org`, source: "staff" }); }
    await createInvite(en, { contactId: CONTACT_A, email: "ann@example.org", source: "signup" });
    at(JAN4 + DAY);
    expect([await minute(en), await minute(en), await minute(en), await minute(en)]).toEqual([10, 10, 3, 0].map((sent) => ({ sent })));
    expect(new Set(out.map((m) => m.to)).size).toBe(23);
    expect(out.some((m) => m.to === "ann@example.org")).toBe(false);
  });

  it("is off unless it is switched on, and a day switches it on from that day", async () => {
    await invited(live());
    at(JAN4 + DAY);
    for (const off of [undefined, "0", "", "2027-01-06", "soon"]) expect(await minute(live({ INVITE_REMINDERS: off })), String(off)).toBeNull();
    expect(remindersOn(live({ INVITE_REMINDERS: "2027-01-05" }), Date.parse("2027-01-05T04:59:00Z"))).toBe(false);
    expect(remindersOn(live({ INVITE_REMINDERS: "2027-01-05" }), Date.parse("2027-01-05T05:00:00Z"))).toBe(true);
    expect(await minute(live({ INVITE_REMINDERS: "2027-01-05" }))).toEqual({ sent: 2 });
    expect(etMidnight(Date.parse("2027-01-05T16:20:30Z"))).toBe(Date.parse("2027-01-05T05:00:00Z") / 1000);
    expect(etMidnight(Date.parse("2027-07-05T03:59:59Z"))).toBe(Date.parse("2027-07-04T04:00:00Z") / 1000);
  });
});

describe("stopping the reminders", () => {
  const stop = (en: Env, body: unknown, write = true) => call(en, `${APP}/api/stop-reminders`, { method: "POST", write, body: JSON.stringify(body) });

  it("the link in any of someone's emails stops them, for a later invitation from staff too, and can be undone", async () => {
    const en = live();
    at(JAN4);
    await createInvite(en, { contactId: CONTACT_A, email: "ann@example.org", source: "staff" });
    at(JAN4 + DAY);
    await minute(en);
    const token = stopOf(out[0]);
    expect(token).not.toBeNull();
    // Staff sent a new one meanwhile: the old email still stops it.
    await createInvite(en, { contactId: CONTACT_A, email: "ann@example.org", source: "staff" });
    expect(await (await stop(en, { token, stop: true })).json()).toEqual({ stopped: true });
    await createInvite(en, { contactId: CONTACT_A, email: "ann@example.org", source: "staff" });
    at(JAN4 + 2 * DAY);
    expect(await minute(en)).toEqual({ sent: 0 });
    expect(await log("account.reminders")).toEqual([{ actor_name: "Reminder email", record_id: CONTACT_A, outcome: "ok", detail: "stopped by them" }]);
    // Staff can't start them again over the person's own no.
    const cookie = await staff(en);
    const said = await (await post(cookie, `reminders/${CONTACT_A}`, { do: "start" }, en)).json<{ account: AccountStatus }>();
    expect(said.account.reminders?.end).toBe("asked");
    // The invitation itself still works, and the person can change their mind.
    expect(await (await stop(en, { token, stop: false })).json()).toEqual({ stopped: false });
    expect(await minute(en)).toEqual({ sent: 1 });
    expect((await new Browser(en).post("/api/member/join", { email: "ann@example.org", code: codeOf(out[1]), password: GOOD_PW, accept: true, photo: GOOD_PHOTO })).status).toBe(200);
  });

  it("filling in the form again is asking again", async () => {
    const en = live();
    at(JAN4);
    const a = await createInvite(en, { contactId: CONTACT_A, email: "ann@example.org", source: "staff" });
    expect(a).not.toBeNull();
    const token = await stopToken(en, (await rows("id"))[0].id as string);
    await stop(en, { token, stop: true });
    await createInvite(en, { contactId: CONTACT_A, email: "ann@example.org", source: "form" });
    at(JAN4 + DAY);
    expect(await minute(en)).toEqual({ sent: 1 });
  });

  it("a link that is made up, cut short or for someone else's invitation opens nothing", async () => {
    const en = live();
    at(JAN4);
    await createInvite(en, { contactId: CONTACT_A, email: "ann@example.org", source: "staff" });
    const good = await stopToken(en, (await rows("id"))[0].id as string);
    for (const token of [undefined, null, "", "x", good.slice(0, -1), `${good.slice(0, -1)}${good.endsWith("0") ? "1" : "0"}`, `${"A".repeat(43)}.${good.split(".")[1]}`])
      expect((await stop(en, { token, stop: true })).status, String(token)).toBe(404);
    for (const body of [{ token: good }, { token: good, stop: "yes" }, { token: good, stop: true, contact: CONTACT_B }]) expect((await stop(en, body)).status).toBe(400);
    expect((await stop(en, { token: good, stop: true }, false)).status).toBe(403);
    expect((await rows("reminders_end"))).toEqual([{ reminders_end: null }]);
    // An invitation that is long gone gives the same answer as one that is there.
    await env.DB.exec("DELETE FROM member_invites");
    expect(await (await stop(en, { token: good, stop: true })).json()).toEqual({ stopped: true });
  });

  it("staff can stop and start them for one person", async () => {
    const en = live();
    at(JAN4);
    await createInvite(en, { contactId: CONTACT_A, email: "ann@example.org", source: "staff" });
    let cookie = await staff(en);
    const step = async (x: unknown) => { const r = await post(cookie, `reminders/${CONTACT_A}`, x, en); return r.status === 200 ? (await r.json<{ account: AccountStatus }>()).account.reminders : r.status; };
    expect(await step({ do: "stop" })).toMatchObject({ on: true, sent: 0, end: "staff" });
    at(JAN4 + DAY);
    expect(await minute(en)).toEqual({ sent: 0 });
    cookie = await staff(en);
    expect(await step({ do: "called" })).toMatchObject({ end: "staff" });
    expect(await step({ do: "start" })).toMatchObject({ end: null });
    expect(await minute(en)).toEqual({ sent: 1 });
    for (const bad of [{}, { do: "nope" }, { do: "stop", id: CONTACT_B }]) expect(await step(bad)).toBe(400);
    expect((await post(cookie, `reminders/${id(30)}`, { do: "stop" }, en)).status).toBe(404);
    expect((await log("account.reminders")).map((l) => l.detail)).toEqual(["stopped", "started"]);
  });
});
