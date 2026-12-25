// One-on-one training (Seth, Dec 24 2026): a handler asks for a session, a trainer sets it and shares notes for that dog.
// Salesforce is a fake here; every person, dog and note is made up.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, cookieFrom, makeEnv } from "./helpers";
import { DOG_A, DOG_B, SF, member, resetFake, salesforce } from "./handler-fake";
import { APP, Browser, CONTACT_A, CONTACT_B, json, outside, type Seen } from "./member-helpers";
import { readOutbox } from "../worker/mail";
import { TOOLS } from "../worker/agent-tools";
import { newsFor } from "../worker/training-sessions-staff";
import { memberSteps } from "../src/lib/steps";
import { linkInInvitation, nextSession, practiceItems, suitsText, zoomLink, type MemberTrainingSession, type MemberTrainingSessions, type StaffSession, type StaffSessionSaved, type StaffSessions } from "../src/lib/training-sessions";

const ORG = "00DWK000000TEST1AA", STAFF = "005WK000000TEST1AA", MINE = "/services/apexrest/wcfmembertrainsession/v1/", BASE = "/services/apexrest/wcfapp/v1";
const S_A = "a0XWK00000OSAAAAAA", S_B = "a0XWK00000OSBBBBBB", REV = "0123456789abcdef0123456789abcdef", LINK = "https://us06web.zoom.us/j/12345678901?pwd=abc";
const hours = (n: number) => new Date(Math.floor(Date.now() / 60_000) * 60_000 + n * 3_600_000).toISOString().replace(".000Z", "Z");
/** Things that must never leave the Worker for a handler. */
const LEAK = { trainer: "LEAK Trainer", trainerId: STAFF, rough: "LEAK rough", rev: "LEAK", email: "leak@example.org" };
const e = makeEnv({ DEV_MOCK: "0", APP_ORIGIN: APP, SF_ORG_ID: ORG, SF_MEMBER_URL: SF, SF_MEMBER_CLIENT_ID: "svc-id", SF_MEMBER_CLIENT_SECRET: "svc-secret" });

beforeEach(async () => {
  resetFake();
  for (const t of ["sessions", "audit_log", "throttle", "outbox", "members", "member_sessions", "member_invites"]) await env.DB.exec(`DELETE FROM ${t}`);
});
afterEach(() => vi.restoreAllMocks());
const log = async (like: string) => (await env.DB.prepare("SELECT action, record_id, outcome, detail FROM audit_log WHERE action LIKE ?1 ORDER BY id").bind(like).all()).results;

describe("the handler's side", () => {
  let inProgram: boolean, lie: string | null, no: string | null, sent: Record<string, unknown>[];
  const row = (id: string, dogId: string, over: Record<string, unknown> = {}) => ({
    id, dogId, status: "Asked", topics: ["Heel"], ask: "Pulls at doors", days: ["Mon"], times: ["Evening"], newTime: false, askedOn: "2026-12-20T15:00:00Z", startsAt: null, minutes: null, link: null,
    sharedOn: null, seen: false, workedOn: null, howItWent: null, practiceNext: null, watchFor: null, ...LEAK, ...over,
  });
  let rows: Record<string, ReturnType<typeof row>[]>;
  const world = () => salesforce((u, init) => {
    if (u.pathname === "/services/apexrest/wcfmemberevents/v1/me") return json({ contactId: u.searchParams.get("contact"), firstName: "Ann", program: inProgram });
    if (!u.pathname.startsWith(MINE)) return undefined;
    const b = init?.method === "POST" ? JSON.parse(String(init.body)) as Record<string, unknown> : null, contact = String(b?.contact ?? u.searchParams.get("contact"));
    if (b) sent.push({ step: u.pathname.slice(MINE.length), ...b });
    if (no && b) return json({ error: no }, 409);
    if (b?.session && !rows[contact].some((r) => r.id === b.session)) return json({ error: "not_found" }, 404);
    return json({ contactId: lie ?? contact, dogs: contact === CONTACT_A ? [{ id: DOG_A, name: "Ranger", microchip: "LEAK" }] : [{ id: DOG_B, name: "Scout" }], topics: ["Heel", "Recall", 5], sessions: rows[contact], ...LEAK });
  });
  beforeEach(() => { inProgram = true; lie = null; no = null; sent = []; rows = { [CONTACT_A]: [row(S_A, DOG_A)], [CONTACT_B]: [row(S_B, DOG_B)] }; });
  const read = async (b: Browser) => (await b.go("/api/member/training-sessions")).json<MemberTrainingSessions>();

  it("comes through field by field: no trainer, no draft, no Ids", async () => {
    world();
    const a = await member(e, CONTACT_A, "ann@example.org");
    rows[CONTACT_A] = [
      row(S_A, DOG_A, { status: "Scheduled", startsAt: hours(48), minutes: 30, link: LINK, workedOn: "LEAK draft" }),
      row(S_B, DOG_A, { status: "Done", startsAt: "2026-12-10T23:00:00Z", minutes: 30, link: "https://zoom.us/j/LEAK", sharedOn: "2026-12-11T15:00:00Z", workedOn: "Doors", practiceNext: "- Sit\n- Wait" }),
      row(S_B, DOG_A, { status: "Done", workedOn: "LEAK: not shared" }), row(S_B, DOG_B), row("x", DOG_A), row(S_B, DOG_A, { status: "Secret" }),
    ];
    const raw = await (await a.go("/api/member/training-sessions")).text(), d = JSON.parse(raw) as MemberTrainingSessions;
    expect(raw).not.toMatch(/LEAK|leak|005WK|a0XWK|003WK/);
    expect(d.dogs).toEqual([{ ref: expect.any(String), name: "Ranger", canAsk: false }]);
    expect(d.topics).toEqual(["Heel", "Recall"]);
    expect(d.sessions.map((s) => [s.state, s.joinUrl, s.notes?.workedOn])).toEqual([["set", LINK, undefined], ["done", null, "Doors"]]);
    expect(Object.keys(d.sessions[0]).sort()).toEqual(["ask", "askedOn", "days", "dog", "joinUrl", "minutes", "newTime", "notes", "ref", "startsAt", "state", "times", "topics"]);
    // Once the time is over they may ask again, even before the notes come. A link that starts the meeting never gets through.
    rows[CONTACT_A] = [row(S_A, DOG_A, { status: "Scheduled", startsAt: hours(-48), minutes: 30, link: "https://zoom.us/s/123?zak=abc" })];
    const again = await read(a);
    expect([again.dogs[0].canAsk, again.sessions[0].joinUrl]).toEqual([true, null]);
    // An answer about someone else is refused.
    lie = CONTACT_B;
    expect((await a.go("/api/member/training-sessions")).status).toBe(502);
  });

  it("asks, moves, calls off and marks as read, and logs only the step", async () => {
    world();
    const a = await member(e, CONTACT_A, "ann@example.org");
    rows[CONTACT_A] = [];
    const dog = (await read(a)).dogs[0].ref, good = { dog, topics: ["Heel"], ask: "Pulls at doors", days: ["Wed", "Mon"], times: [] };
    expect((await a.post("/api/member/training-sessions", good)).status).toBe(200);
    expect(sent).toEqual([{ step: "ask", contact: CONTACT_A, dog: DOG_A, topics: ["Heel"], ask: "Pulls at doors", days: ["Mon", "Wed"], times: [] }]);
    for (const over of [{ topics: ["a", "b", "c", "d", "e", "f"] }, { topics: ["Heel", "Heel"] }, { topics: [" Heel"] }, { ask: 5 }, { ask: "x".repeat(1001) }, { days: ["Monday"] }, { days: ["Mon", "Mon"] }, { times: "Evening" }, { trainer: STAFF }])
      expect((await a.post("/api/member/training-sessions", { ...good, ...over })).status, JSON.stringify(over).slice(0, 60)).toBe(400);
    expect((await a.post("/api/member/training-sessions", { ...good, topics: [], ask: "  " })).body).toEqual({ error: "bad_ask" });
    expect((await a.post("/api/member/training-sessions", { ...good, dog: DOG_A })).body).toEqual({ error: "bad_dog" });
    expect(sent).toHaveLength(1);
    no = "already_asked";
    expect(await a.post("/api/member/training-sessions", good)).toEqual({ status: 409, body: { error: "already_asked" } });
    no = null;
    rows[CONTACT_A] = [row(S_A, DOG_A)];
    const ref = (await read(a)).sessions[0].ref;
    expect((await a.post(`/api/member/training-sessions/${ref}/time`, { days: [], times: ["Morning"] })).status).toBe(200);
    for (const step of ["cancel", "seen"]) expect((await a.post(`/api/member/training-sessions/${ref}/${step}`, {})).status).toBe(200);
    expect(sent.slice(2)).toEqual([{ step: "time", contact: CONTACT_A, session: S_A, days: [], times: ["Morning"] }, { step: "cancel", contact: CONTACT_A, session: S_A }, { step: "seen", contact: CONTACT_A, session: S_A }]);
    no = "too_late";
    expect((await a.post(`/api/member/training-sessions/${ref}/cancel`, {})).body).toEqual({ error: "session_changed" });
    const said = await log("member.training_session%");
    expect(said.map((x) => [x.action, x.outcome, x.detail])).toEqual([
      ["member.training_session.ask", "ok", null], ["member.training_session.ask", "denied", "already_asked"], ["member.training_session.time", "ok", null],
      ["member.training_session.cancel", "ok", null], ["member.training_session.cancel", "denied", "too_late"],
    ]);
    expect(JSON.stringify(said)).not.toMatch(/Heel|Ranger|door/);
  });

  it("never opens or changes someone else's", async () => {
    world();
    const a = await member(e, CONTACT_A, "ann@example.org"), b = await member(e, CONTACT_B, "bo@example.org");
    const his = await read(b), bodies: Record<string, unknown> = { time: { days: [], times: [] }, cancel: {}, seen: {} };
    for (const [step, body] of Object.entries(bodies)) {
      for (const ref of [his.sessions[0].ref, S_B, his.dogs[0].ref]) expect((await a.post(`/api/member/training-sessions/${ref}/${step}`, body)).status, `${step} ${ref.slice(0, 8)}`).toBe(404);
      for (const k of ["contact", "contactId", "session"]) expect((await a.post(`/api/member/training-sessions/${his.sessions[0].ref}/${step}`, { ...body as object, [k]: CONTACT_B })).status).toBe(400);
    }
    expect((await a.post("/api/member/training-sessions", { dog: his.dogs[0].ref, topics: ["Heel"], ask: "", days: [], times: [] })).body).toEqual({ error: "bad_dog" });
    expect((await a.go(`/api/member/training-sessions?contact=${CONTACT_B}`)).status).toBe(400);
    // Someone WCF has in no program never reaches it.
    inProgram = false;
    expect((await a.go("/api/member/training-sessions")).status).toBe(404);
    expect(sent).toEqual([]);
    expect((await new Browser(e).go("/api/member/training-sessions")).status).toBe(401);
  });
});

describe("the trainers' side", () => {
  let one: Record<string, unknown>, after: Record<string, unknown>, refuse: [number, string] | null;
  /** The answer to a change never comes back: after Salesforce saved it, or without it being saved. */
  let lost: "saved" | "not saved" | null;
  const base = () => ({ id: S_A, personId: CONTACT_A, person: "Ann Example", dog: "Ranger", status: "Asked", topics: ["Heel"], ask: "Pulls", days: ["Mon"], times: [], newTime: false, askedOn: "2026-12-20T15:00:00Z", trainerId: null, trainer: null, startsAt: null, minutes: null,
    link: null, sharedOn: null, seenOn: null, workedOn: null, howItWent: null, practiceNext: null, watchFor: null, rough: null, rev: REV, earlier: [], phone: "LEAK" });
  const world = (): Seen[] => outside((u, init) => {
    if (u.href === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SF, id: `https://test.salesforce.com/id/${ORG}/${STAFF}` });
    if (u.href.startsWith("https://test.salesforce.com/id/")) return json({ user_id: STAFF, organization_id: ORG, display_name: "Pat Staff", active: true });
    if (!u.pathname.startsWith(`${BASE}/training-sessions/`)) return undefined;
    if (refuse && (init?.method === "POST" || refuse[0] === 403)) return json({ error: refuse[1] }, refuse[0]);
    if (lost && init?.method === "POST") {
      if (lost === "saved") one = { ...one, ...after };
      return new Response("", { status: 504 });
    }
    if (u.pathname.endsWith("/list")) return json({ sessions: [one, { id: "x" }], trainers: [{ id: STAFF, name: "Pat Staff", me: true, email: "LEAK" }, { id: "x", name: "y" }] });
    return json(init?.method === "POST" ? { ...one, ...after, email: "ann@example.org" } : one);
  });
  async function signIn(): Promise<string> {
    const start = await call(e, `${APP}/auth/login`);
    return cookieFrom(await call(e, `${APP}/auth/callback?code=abc&state=${encodeURIComponent(new URL(start.headers.get("location")!).searchParams.get("state")!)}`));
  }
  const post = (cookie: string | undefined, path: string, body: unknown, write = true) => call(e, `${APP}/api/training-sessions/${path}`, { cookie, method: "POST", write, body: JSON.stringify(body) });
  const plan = (over: Record<string, unknown> = {}) => ({ rev: REV, startsAt: hours(48), minutes: 30, trainer: STAFF, link: LINK, ...over });
  const notes = (over: Record<string, unknown> = {}) => ({ rev: REV, rough: "mine", workedOn: "Doors", howItWent: "", practiceNext: "Sit\nWait", watchFor: null, share: true, ...over });
  beforeEach(() => { one = base(); after = {}; refuse = null; lost = null; });

  it("needs a staff sign-in, the role, and the app's own page", async () => {
    world();
    expect((await call(e, `${APP}/api/training-sessions`)).status).toBe(401);
    const cookie = await signIn();
    expect((await post(cookie, `${S_A}/cancel`, { rev: REV }, false)).status).toBe(403);
    for (const p of ["?x=1", "/nope", `/${S_A}?x=1`]) expect((await call(e, `${APP}/api/training-sessions${p}`, { cookie })).status, p).toBe(400);
    refuse = [403, "forbidden"];
    for (const p of ["", `/${S_A}`]) expect((await call(e, `${APP}/api/training-sessions${p}`, { cookie })).status).toBe(403);
    expect((await post(cookie, `${S_A}/schedule`, plan())).status).toBe(403);
    expect((await log("training_session%")).map((x) => x.outcome)).toEqual(["denied"]);
    expect(TOOLS.map((t) => t.name).join()).not.toMatch(/session/i);
  });

  it("sets a time and tells the handler neutrally, once", async () => {
    world();
    const cookie = await signIn();
    const list = await (await call(e, `${APP}/api/training-sessions`, { cookie })).json<StaffSessions>();
    expect([list.sessions.length, list.trainers]).toEqual([1, [{ id: STAFF, name: "Pat Staff", me: true }]]);
    after = { status: "Scheduled", startsAt: hours(48), minutes: 30, link: LINK, trainer: "Pat Staff", trainerId: STAFF };
    const res = await post(cookie, `${S_A}/schedule`, plan()), raw = await res.text(), d = JSON.parse(raw) as StaffSessionSaved;
    expect([res.status, d.session.status, d.session.link, d.told]).toEqual([200, "Scheduled", LINK, "held"]);
    expect(raw).not.toMatch(/ann@example\.org|LEAK/);
    const [mail, ...rest] = await readOutbox(e);
    expect(rest).toEqual([]);
    expect([mail.to, mail.subject]).toEqual(["ann@example.org", "Your meeting with WCF has a time"]);
    expect(mail.text).toContain("Eastern time");
    expect(mail.subject + mail.text).not.toMatch(/Ranger|dog|train|handler|Pat|Heel|zoom\.us/i);
    // Only the length changed: nothing new to tell.
    one = { ...one, ...after }; after = { ...after, minutes: 45 };
    expect((await (await post(cookie, `${S_A}/schedule`, plan({ minutes: 45 }))).json<StaffSessionSaved>()).told).toBeNull();
    expect(await readOutbox(e)).toHaveLength(1);
    expect(await log("training_session%")).toEqual([1, 2].map(() => ({ action: "training_session.schedule", record_id: S_A, outcome: "ok", detail: null })));
  });

  it("checks a time before asking Salesforce, and passes on why one was refused", async () => {
    const seen = world(), cookie = await signIn();
    for (const [over, code] of [[{ startsAt: hours(-1) }, "bad_time"], [{ startsAt: "tomorrow" }, "bad_time"], [{ link: "https://us06web.zoom.us/s/123?zak=abc" }, "bad_link"], [{ link: "https://zoom.us.example.org/j/1" }, "bad_link"],
      [{ minutes: 31 }, "bad_request"], [{ trainer: "x" }, "bad_request"], [{ rev: "x" }, "bad_request"], [{ extra: 1 }, "bad_request"]] as const)
      expect([(await (await post(cookie, `${S_A}/schedule`, plan(over))).json<{ error: string }>()).error, code], JSON.stringify(over)).toEqual([code, code]);
    expect(seen.some((s) => s.method === "POST" && s.url.includes("training-sessions"))).toBe(false);
    for (const [status, code, says] of [[409, "changed", "changed"], [409, "closed", "session_closed"], [400, "bad_trainer", "bad_trainer"]] as const) {
      refuse = [status, code];
      const r = await post(cookie, `${S_A}/schedule`, plan());
      expect([r.status, await r.json()]).toEqual([409, { error: says }]);
    }
    expect(await readOutbox(e)).toEqual([]);
  });

  it("saves a draft quietly, and tells the handler when notes are first shared", async () => {
    const seen = world(), cookie = await signIn();
    one = { ...one, status: "Scheduled", startsAt: hours(-2), minutes: 30, link: LINK };
    after = { rough: "mine", workedOn: "Doors" };
    expect((await (await post(cookie, `${S_A}/notes`, notes({ share: false }))).json<StaffSessionSaved>()).told).toBeNull();
    expect(JSON.parse(seen.at(-1)!.body!)).toEqual({ id: S_A, rev: REV, share: false, rough: "mine", workedOn: "Doors", howItWent: null, practiceNext: "Sit\nWait", watchFor: null });
    after = { ...after, status: "Done", sharedOn: hours(0), link: null };
    expect((await (await post(cookie, `${S_A}/notes`, notes())).json<StaffSessionSaved>()).told).toBe("held");
    one = { ...one, ...after };
    // Put right after sharing: no second email.
    expect((await (await post(cookie, `${S_A}/notes`, notes())).json<StaffSessionSaved>()).told).toBeNull();
    const mails = await readOutbox(e);
    expect(mails.map((m) => m.subject)).toEqual(["Something new is in your WCF account"]);
    expect(mails[0].text).not.toMatch(/Ranger|dog|train|notes|Doors|Pat/i);
    expect((await (await post(cookie, `${S_A}/notes`, notes({ workedOn: " ", practiceNext: "" }))).json())).toEqual({ error: "no_notes" });
    expect((await post(cookie, `${S_A}/notes`, notes({ rough: "x".repeat(10_001) }))).status).toBe(400);
    const said = await log("training_session%");
    expect(said.map((x) => x.action)).toEqual(["training_session.draft", "training_session.share", "training_session.share"]);
    expect(JSON.stringify(said)).not.toMatch(/Doors|mine|Ranger/);
  });

  it("knows a change was saved when Salesforce's answer is lost, and says the handler's email didn't go out", async () => {
    world();
    const cookie = await signIn(), at = hours(48), NEXT = "f".repeat(32);
    after = { status: "Scheduled", startsAt: at, minutes: 30, link: LINK, trainer: "Pat Staff", trainerId: STAFF, rev: NEXT };
    lost = "saved";
    const res = await post(cookie, `${S_A}/schedule`, plan({ startsAt: at })), d = await res.json<Partial<StaffSessionSaved>>();
    expect([res.status, d.session?.status, d.session?.startsAt, d.session?.rev, d.told]).toEqual([200, "Scheduled", at, NEXT, "failed"]);
    // The handler's address came with the answer that was lost, so nothing could be sent: the trainer is told to let them know.
    expect(await readOutbox(e)).toEqual([]);
    // Notes shared the same way.
    one = { ...one, startsAt: hours(-2), rev: REV };
    after = { status: "Done", sharedOn: hours(0), link: null, rough: "mine", workedOn: "Doors", practiceNext: "Sit\nWait", rev: NEXT };
    expect([(await (await post(cookie, `${S_A}/notes`, notes())).json<Partial<StaffSessionSaved>>()).told, one.status]).toEqual(["failed", "Done"]);
    // Not saved, and no answer: still an error, and nothing is claimed.
    one = base(); after = {}; lost = "not saved";
    const no = await post(cookie, `${S_A}/schedule`, plan({ startsAt: at }));
    expect([no.status, await no.json()]).toEqual([502, { error: "salesforce_unavailable" }]);
    // A session that reads differently from what was asked isn't taken for this change.
    one = { ...base(), status: "Scheduled", startsAt: hours(24), minutes: 30, link: LINK, trainer: "Pat Staff", trainerId: STAFF };
    expect((await post(cookie, `${S_A}/schedule`, plan({ startsAt: at }))).status).toBe(502);
    expect((await post(cookie, `${S_A}/cancel`, { rev: REV })).status).toBe(502);
    expect((await log("training_session%")).map((x) => `${String(x.action).split(".")[1]} ${x.outcome}`)).toEqual(["schedule ok", "share ok", "schedule error", "schedule error", "cancel error"]);
  });
});

describe("what both sides share", () => {
  const s = (over: Partial<MemberTrainingSession>): MemberTrainingSession => ({ ref: "r", dog: "Ranger", state: "set", topics: [], ask: null, days: [], times: [], newTime: false, askedOn: null, startsAt: hours(24), minutes: 30, joinUrl: null, notes: null, ...over });
  const parts = { workedOn: null, howItWent: null, practiceNext: null, watchFor: null };

  it("tells a joining link from one that starts the meeting, and finds it in an invitation", () => {
    expect([LINK, "https://zoom.us/my/some.room", "https://us06web.zoom.us/w/1"].map(zoomLink)).not.toContain(null);
    for (const x of ["https://zoom.us/s/1", "https://zoom.us/j/1?zak=a", "http://zoom.us/j/1", "https://evilzoom.us/j/1", "https://zoom.us/j/1\"onclick", null, 5]) expect(zoomLink(x), String(x)).toBeNull();
    expect(linkInInvitation(`Pat is inviting you.\n\nJoin Zoom Meeting\n${LINK}\n\nMeeting ID: 123`)).toBe(LINK);
    expect(linkInInvitation("Start: https://zoom.us/s/1")).toBeNull();
  });

  it("reads days and practice lines the way people wrote them", () => {
    expect(suitsText([], [])).toBe("Any day, any time");
    expect(suitsText(["Mon", "Wed", "Fri"], ["Morning", "Evening"])).toBe("Mondays, Wednesdays or Fridays, in the morning or evening");
    expect(practiceItems("- Sit\n2. Wait\n\n\u2022 5 doorways a day\n3 minutes of settle")).toEqual(["Sit", "Wait", "5 doorways a day", "3 minutes of settle"]);
  });

  it("puts a set session and unread notes on My steps", () => {
    const list = [s({}), s({ dog: "Late", startsAt: hours(-24) }), s({ state: "done", notes: { ...parts, sharedOn: hours(0), seen: false } }), s({ state: "done", notes: { ...parts, sharedOn: hours(0), seen: true } }), s({ state: "asked", startsAt: null })];
    expect(nextSession(list)).toBe(list[0]);
    expect(memberSteps({ sessions: list }, hours(0).slice(0, 10)).map((x) => x.kind)).toEqual(["session", "notes"]);
  });

  it("has an email only for a new time, a call-off and first notes", () => {
    const row = (over: Partial<StaffSession>) => ({ status: "Asked", startsAt: null, ...over }) as StaffSession, set = row({ status: "Scheduled", startsAt: hours(24) });
    expect(newsFor(set, row({ status: "Scheduled", startsAt: hours(48) }), APP)?.subject).toBe("Your meeting with WCF has a new time");
    expect(newsFor(set, row({ status: "Cancelled" }), APP)?.subject).toBe("Your meeting with WCF is off");
    for (const [a, b] of [[set, set], [row({ status: "Done" }), row({ status: "Done" })]]) expect(newsFor(a, b, APP)).toBeNull();
  });
});
