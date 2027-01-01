// Board meetings, votes and minutes (worker/board-meetings.ts, member-board.ts; Seth, Dec 31 2026). Salesforce (WCF_BoardMeetings) decides
// what counts: these tests check what the Worker refuses, passes on and logs, the words both sides share, the two PDFs, and one made-up
// meeting run from the first draft to approved minutes with several people signed in. Every name, meeting and motion here is invented.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BOARD_NO, CONSENT_VERSION, CONSENT_WORDS, MAX, agendaTimes, firstName, isJoinLink, mineSays, motionSays, newAgenda, rollWords, stillToAnswer, whereItStands,
  type BoardChat, type BoardHome, type BoardMe, type BoardPeople, type BoardYours, type ItemFull, type ItemHead, type MeetingFull, type Motion, type Seat,
} from "../src/lib/board-meetings";
import { initials } from "../src/lib/photo";
import { agendaPdf, minutesPdf } from "../worker/board-meeting-pdf";
import { agendaOf, clean, dayOf, readRef, reveal, conceal, shapeMeeting, shapeMotion, timeOf } from "../worker/board-meetings-data";
import { resetBoardMeetings } from "../worker/board-meetings-sample";
import { boardAccountsOpen, boardWrittenOpen } from "../worker/board-open";
import { guestRoom } from "../worker/class-call";
import { todayEt } from "../worker/time";
import { call, cookieFrom, makeEnv, pdfWords } from "./helpers";
import { Browser, json, mails } from "./member-helpers";

const BASE = "https://app.warriorschoice.org", LOCAL = "http://localhost:5173", ORG = "00DWK000000TEST1AA", USER = "005WK000000TBOARDA";
const SFHOST = "https://example--sandbox.sandbox.my.salesforce.com", SF = `${SFHOST}/services/apexrest/wcfapp/v1/board-meetings`;
const MEET = "a5AWK000001MEET1AA", ITEM = "a5BWK000001ITEM1AA", MOT = "a5CWK000001MOTN1AA", S1 = "a5DWK000001SEAT1AA", S2 = "a5DWK000001SEAT2AA", S3 = "a5DWK000001SEAT3AA", PERSON = "003WK000001PERSNAA";
const KEY = "press-0000000000000001", SEEN = "2027-01-05T15:00:00.123Z";

const seat = (id: string, name: string, more: Record<string, unknown> = {}) => ({ id, name, office: null, type: "Director", voting: true, active: true, verified: true, open: true, personId: PERSON, person: "Leak Person", ...more }) as Seat;
const SEATS = [seat(S1, "Director One", { office: "Chair" }), seat(S2, "Director Two"), seat(S3, "Trustee Three", { voting: false, type: "Non-voting trustee" })];
const motion = (more: Partial<Motion> = {}): Motion => ({
  id: MOT, ref: "M-0001", way: "Meeting", meetingId: MEET, itemId: ITEM, itemRevision: 1, minutesOfId: null, wording: "RESOLVED, that the club walks on Saturdays.", movedById: S1, secondedById: S2, state: "Closed", setNeeded: null, neededWhy: null, dueOn: null,
  openedAt: SEEN, closedAt: "2027-01-05T15:20:00.000Z", inOffice: 2, present: 2, needed: 2, for: 2, against: 0, abstained: 0, recused: 0, result: "Carried", recordUrl: null, minutesStatus: "Draft",
  votes: [{ seatId: S1, vote: "For", bySecretary: false, at: SEEN, signature: null }, { seatId: S2, vote: "For", bySecretary: true, at: SEEN, signature: null }], answered: [S1, S2], mine: null, ...more,
});
const itemHead = (more: Record<string, unknown> = {}) => ({
  id: ITEM, code: "BI-1", topic: "A second map board", section: "New business", lane: "Decision", neededBy: null, meetingId: null, cycleId: null, cycle: null, cycleStatus: null, disposition: null, decidedOn: null, recordUrl: null, asked: [], done: 0, motion: null, revision: 1, createdAt: SEEN, ...more,
}) as ItemHead;
const WHO = { secretary: true, chair: false, responder: false, seatId: null, votes: false };
const meeting = (more: Record<string, unknown> = {}) => ({
  id: MEET, ref: "BM-0001", title: "Winter meeting", kind: "Quarterly", status: "Ended", startsAt: "2027-01-05T15:00:00.000Z", minutes: 60, place: "Zoom", zoom: true, minutesStatus: "Draft", minutesVersion: 0,
  presidingId: S1, recorder: "Sam Sample", zoomLink: "https://us06web.zoom.us/j/93000000001?pwd=abc", zoomPass: "123456", zoomOld: false, noticeOn: "2026-12-28", noticeHow: "Email", noticeRecord: null, inOffice: 2, quorumNeeded: 2, quorumSet: false, quorumBasis: null,
  openedAt: "2027-01-05T15:02:00.000Z", adjournedAt: "2027-01-05T15:51:00.000Z", guests: null, agenda: [{ key: "call", title: "Call to order", minutes: 5, who: null, about: null, notes: "Agenda adopted as sent." }, { key: "new", title: "New business", minutes: 10, who: "Director One", about: "The map board", notes: null }],
  nextAt: null, minutesBy: "Sam Sample", minutesSentOn: null, minutesApprovedOn: null, minutesBasis: null, minutesRecord: null, seen: SEEN,
  attendance: [{ seatId: S1, plan: "Coming", hereAt: null, state: "Present", how: "Zoom" }, { seatId: S2, plan: null, hereAt: null, state: "Present", how: "In person" }, { seatId: S3, plan: null, hereAt: null, state: "Absent", how: null }],
  motions: [motion()], replies: [], tasks: [{ id: "a5EWK000001TASK1AA", ref: "BT-1", kind: "Action", itemId: null, item: null, meetingId: MEET, what: "Ask the park", seatId: S1, person: null, dueOn: "2027-01-20", doneOn: null, answer: null, mine: false }],
  items: [itemHead({ meetingId: MEET })], seats: SEATS, roles: WHO, ...more,
});
const full = (more: Record<string, unknown> = {}): MeetingFull => shapeMeeting(meeting(more), MEET, false);

describe("the words both sides share", () => {
  it("never calls an item approved before the Secretary recorded it", () => {
    const at = (more: Record<string, unknown>) => whereItStands(itemHead(more));
    const m = (more: Record<string, unknown>) => ({ id: MOT, way: "Meeting", state: "Closed", result: "Carried", closedAt: SEEN, meetingId: MEET, minutesStatus: "Draft", recorded: false, ...more });
    expect(at({})).toEqual({ stage: "new", words: "Not decided" });
    expect(at({ asked: [S1, S2], done: 1 }).words).toBe("Being reviewed: 1 of 2 done");
    expect(at({ asked: [S1], done: 1 }).words).toBe("Reviewed, waiting for a meeting");
    expect(at({ meetingId: MEET }).stage).toBe("agenda");
    expect(at({ motion: m({ state: "Open", result: null }) }).stage).toBe("voting");
    for (const [minutesStatus, words] of [["Draft", "Carried, minutes not approved yet"], ["Approved", "Carried, signed minutes not filed yet"], ["Filed", "Carried, waiting for the Secretary to record it"]]) expect(at({ motion: m({ minutesStatus }) })).toEqual({ stage: "carried", words });
    expect(at({ motion: m({ result: "Not carried" }) }).words).toBe("Did not carry, not recorded yet");
    expect(at({ motion: m({ way: "Written" }) }).words).toMatch(/signed record not filed yet/);
    expect(at({ motion: m({ way: "Written", result: "Not carried" }) }).words).toBe("Not signed by everyone, so it needs a meeting");
    expect(at({ disposition: "Approved", motion: m({}) })).toEqual({ stage: "decided", words: "Approved" });
    expect(at({ disposition: "Pending formal action" }).stage).toBe("new");
  });
  it("says a result with the numbers it rests on, and nobody's silence as a vote", () => {
    expect(motionSays(motion())).toBe("Carried: 2 for, 0 against. 2 voting directors present, 2 needed.");
    expect(motionSays(motion({ for: 1, abstained: 1, result: "Not carried" }))).toBe("Not carried: 1 for, 0 against, 1 abstained. 2 voting directors present, 2 needed.");
    expect(motionSays(motion({ state: "Open", answered: [S1] }))).toBe("Voting is open: 1 answered");
    expect(motionSays(motion({ way: "Written", state: "Open", votes: [{ seatId: S1, vote: "Signed", bySecretary: false, at: SEEN, signature: "One" }] }))).toBe("1 of 2 directors have signed");
    expect(motionSays(motion({ way: "Written", for: 2 }))).toBe("In effect: all 2 voting directors signed");
    const here = full().attendance;
    expect(stillToAnswer(motion({ state: "Open", answered: [S1] }), SEATS, here).map((s) => s.id)).toEqual([S2]);
    expect(stillToAnswer(motion({ way: "Written", state: "Open", answered: [] }), SEATS, []).map((s) => s.id)).toEqual([S1, S2]);
  });
  it("gives the roll call as it was marked, and says who wasn't marked", () => {
    expect(rollWords(full())).toEqual({ present: "Director One (Chair, by Zoom); Director Two (in person)", others: "", left: "", absent: "", quorum: "Met: 2 of 2 voting directors in office came, 2 needed (a majority of the directors in office)" });
    const r = rollWords(full({ attendance: [{ seatId: S1, plan: null, hereAt: null, state: "Left", how: null }, { seatId: S3, plan: null, hereAt: null, state: "Present", how: "Phone" }], quorumBasis: "Section 9 (sample)" }));
    expect(r).toEqual({ present: "", others: "Trustee Three (by phone)", left: "Director One (Chair)", absent: "Director Two (not marked)", quorum: "Not met: 1 of 2 voting directors in office came, 2 needed (Section 9 (sample))" });
  });
  it("starts from WCF's own agenda, an hour long, and knows Zoom's links from any other", () => {
    const { total, starts } = agendaTimes(newAgenda(), "2027-01-05T15:00:00.000Z");
    expect([total, starts[0], starts[1]]).toEqual([60, "2027-01-05T15:00:00.000Z", "2027-01-05T15:05:00.000Z"]);
    expect(agendaTimes(newAgenda(), null).starts.every((x) => x === null)).toBe(true);
    expect(agendaOf(newAgenda())).toEqual(newAgenda());
    expect(isJoinLink("https://us06web.zoom.us/j/93000000001?pwd=abc")).toBe(true);
    for (const x of ["https://us06web.zoom.us/s/93000000001?zak=HOST", "https://zoom.us.example.org/j/93000000001", "http://zoom.us/j/93000000001", "https://zoom.us/j/abc", null]) expect(isJoinLink(x), String(x)).toBe(false);
  });
  it("tells a board member what waits and where, and never what a vote is about in the row", () => {
    for (const kind of ["now", "plan", "minutes", "sign", "review", "action"] as const) {
      const s = mineSays({ kind, id: "sealed-ref", title: "Winter meeting", due: null });
      expect(s.href, kind).toMatch(/^\/member\/board/);
      expect(s.go.length > 0 && s.detail.length > 0, kind).toBe(true);
    }
  });
});

describe("what to call someone", () => {
  it("goes by the short name WCF gives, and else by the first", () => {
    expect(["Sample Walker", "Christopher (Chris) Walker", "Samuel \u201cSam\u201d Walker", "Dr. Pat Walker", "Walker"].map(firstName)).toEqual(["Sample", "Chris", "Sam", "Pat", "Walker"]);
  });
});

describe("what may be sent", () => {
  it("refuses a box that is too long, a day that isn't one, and anything it doesn't know", () => {
    expect(dayOf("2027-02-28")).toBe("2027-02-28");
    for (const x of ["2027-02-30", "1/2/2027", 5]) expect(typeof dayOf(x), String(x)).toBe("symbol");
    expect(timeOf(SEEN)).toBe(SEEN);
    expect(typeof timeOf("tomorrow")).toBe("symbol");
    expect(clean({ a: 1 }, {}, {})).toBeNull();
    const parts = newAgenda();
    for (const bad of [[...parts, parts[0]], [{ ...parts[0], extra: 1 }], [{ ...parts[0], title: "" }], [{ ...parts[0], minutes: -1 }], [{ ...parts[0], notes: "x".repeat(MAX.partNotes + 1) }], "agenda"]) expect(typeof agendaOf(bad)).toBe("symbol");
  });
  it("shapes an answer field by field, and drops a vote it can't read", () => {
    const m = shapeMotion({ ...motion(), secret: "leak-me", votes: [{ seatId: S1, vote: "For", at: SEEN, email: "leak-me" }, { seatId: S2, vote: "Maybe" }, { seatId: "x", vote: "For" }] })!;
    expect(m.votes).toEqual([{ seatId: S1, vote: "For", bySecretary: false, at: SEEN, signature: null }]);
    expect(JSON.stringify(m)).not.toContain("leak-me");
    expect(shapeMotion({ ...motion(), state: "Approved" })).toBeNull();
    expect(full({ zoomLink: "https://us06web.zoom.us/s/93000000001?zak=HOST" }).zoomLink).toBeNull();
    expect(() => shapeMeeting(meeting({ id: "a5AWK000001OTHERAA" }), MEET, false)).toThrow();
  });
  it("gives a board member sealed refs of their own and seats by number, never whose record a seat is", async () => {
    const e = makeEnv(), d = await conceal(e, "003WK0000000AAAAAA", full({ roles: { ...WHO, secretary: false } })), text = JSON.stringify(d);
    expect(text).not.toMatch(/a5[A-E]WK|003WK|Leak Person|verified|personId/);
    expect(d.seats.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
    expect(d.attendance.map((a) => a.seatId)).toEqual(["s1", "s2", "s3"]);
    expect([d.presidingId, d.motions[0].movedById, d.motions[0].answered.join()]).toEqual(["s1", "s1", "s1,s2"]);
    expect(await readRef(e, "003WK0000000AAAAAA", d.id)).toBe(MEET);
    expect(await readRef(e, "003WK0000000BBBBBB", d.id)).toBeNull();
    for (const x of [MEET, "s1", "", null, `${d.id.slice(0, -4)}AAAA`]) expect(await readRef(e, "003WK0000000AAAAAA", x), String(x)).toBeNull();
  });
  it("gives the Chair and the Secretary a ref for each seat, the same one on every read, and reads back only their own", async () => {
    const e = makeEnv(), A = "003WK0000000AAAAAA", d = await conceal(e, A, full()), again = await conceal(e, A, full()), text = JSON.stringify(d);
    expect(text).not.toMatch(/a5[A-E]WK|003WK|Leak Person|verified|personId/);
    expect(again).toEqual(d); // a box that is open on the page still names the same seat after the page reads again
    expect(new Set([...d.seats.map((s) => s.id), d.id, d.motions[0].id]).size).toBe(5);
    expect([d.presidingId, d.motions[0].answered[1]]).toEqual([d.seats[0].id, d.seats[1].id]);
    const other = await conceal(e, "003WK0000000BBBBBB", full());
    expect(other.seats[0].id).not.toBe(d.seats[0].id);
    const sent = { id: d.motions[0].id, seatId: d.seats[1].id, seatIds: [d.seats[0].id], itemId: null, vote: "For" };
    expect(await reveal(e, A, sent)).toEqual({ id: MOT, seatId: S2, seatIds: [S1], itemId: null, vote: "For" });
    for (const bad of [{ id: MOT }, { seatId: S2 }, { seatIds: [S1] }, { ownerId: S1 }, { id: other.id }, { seatIds: [d.seats[0].id, other.seats[0].id] }, { movedById: "s1" }, { id: 7 }]) expect(await reveal(e, A, bad), JSON.stringify(bad)).toBeNull();
  });
});

describe("the two PDFs", () => {
  it("puts the agenda in order with its times and each motion's exact words", () => {
    const { words } = pdfWords(agendaPdf(full({ status: "Planned", openedAt: null, adjournedAt: null, motions: [motion({ state: "Draft", votes: [], result: null }), motion({ id: "a5CWK000001MOTN2AA", ref: "M-0002", state: "Withdrawn", wording: "Old words" })] })));
    expect(words).toMatch(/01 Call to order/);
    expect(words).toMatch(/10:05 AM ET/);
    expect(words).toContain("RESOLVED, that the club walks on Saturdays.");
    expect(words).toContain("A second map board");
    expect(words).not.toMatch(/Old words|adopted as sent/);
  });
  it("says a draft is a draft, who voted how, and which gaps nobody filled in", () => {
    const { words } = pdfWords(minutesPdf(full()));
    expect(words).toMatch(/Draft\. Not approved/);
    expect(words).toContain("Agenda adopted as sent.");
    expect(words).toContain("Nothing was written down for this part.");
    expect(words).toMatch(/M-0001: Carried/);
    expect(words).toMatch(/Director Two \(spoken, typed in by the Secretary\)/);
    expect(words).toContain("Ask the park");
    expect(pdfWords(minutesPdf(full({ minutesStatus: "Approved", minutesVersion: 2, minutesApprovedOn: "2027-02-01", minutesBasis: "Motion M-0009, carried" }))).words).toMatch(/Approved on February 1, 2027\. Motion M-0009, carried/);
    // An open vote is no result: nobody reads one from the minutes.
    expect(pdfWords(minutesPdf(full({ motions: [motion({ state: "Open", result: null })] }))).words).toMatch(/M-0001: Not voted on/);
  });
});

describe("the staff routes, against Salesforce", () => {
  let asked: { method: string; path: string; body: Record<string, unknown> | null }[], refuse: [number, string] | null, answer: unknown;
  const live = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, BOARD_ACCOUNTS: "1", BOARD_WRITTEN_CONSENT: "1" }), closed = makeEnv({ DEV_MOCK: "0", SF_ORG_ID: ORG, BOARD_ACCOUNTS: "0", BOARD_WRITTEN_CONSENT: "0" });
  const home = (more: Record<string, unknown> = {}) => ({ roles: WHO, seats: SEATS, meetings: [meeting()], written: [], items: [itemHead()], tasks: [], replied: [], chat: { total: 0, news: 0, lastAt: null }, ...more });
  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM audit_log").run();
    asked = []; refuse = null; answer = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "https://test.salesforce.com/services/oauth2/token") return json({ access_token: "access-1", refresh_token: "refresh-1", instance_url: SFHOST, id: `https://test.salesforce.com/id/${ORG}/${USER}` });
      if (url.startsWith("https://test.salesforce.com/id/")) return json({ user_id: USER, organization_id: ORG, display_name: "Sam Staff", active: true });
      if (!url.startsWith(SF)) throw new Error("unexpected fetch " + url);
      asked.push({ method: init?.method ?? "GET", path: url.slice(SF.length), body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null });
      if (refuse) return json({ error: refuse[1] }, refuse[0]);
      return json(answer ?? { id: MEET });
    });
  });
  afterEach(() => vi.restoreAllMocks());
  const signIn = async (e = live) => {
    const state = new URL((await call(e, `${BASE}/auth/login`)).headers.get("location")!).searchParams.get("state")!;
    return cookieFrom(await call(e, `${BASE}/auth/callback?code=abc&state=${encodeURIComponent(state)}`));
  };
  const get = async (path: string, e = live) => call(e, `${BASE}/api/board-meetings${path}`, { cookie: await signIn(e) });
  async function send(what: string, body: unknown, o: { key?: string | null; write?: boolean; e?: typeof live } = {}) {
    const key = o.key === undefined ? KEY : o.key;
    const r = await call(o.e ?? live, `${BASE}/api/board-meetings/${what}`, { method: "POST", cookie: await signIn(o.e), write: o.write ?? true, headers: key ? { "X-WCF-Save": key } : {}, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json<Record<string, unknown>>() };
  }
  const log = async () => (await env.DB.prepare("SELECT * FROM audit_log WHERE action LIKE 'boardmeeting.%' ORDER BY id").all<Record<string, unknown>>()).results;

  it("needs a staff sign-in, reads through Salesforce, and passes on only the fields it knows", async () => {
    for (const p of ["", `/meeting/${MEET}`, `/item/${ITEM}`, "/chat", `/meeting/${MEET}/minutes.pdf`]) expect((await call(live, `${BASE}/api/board-meetings${p}`)).status, p).toBe(401);
    expect(asked).toEqual([]);
    answer = home({ secret: "leak-me", meetings: [{ ...meeting(), note: "leak-me" }, { id: "odd" }] });
    const text = await (await get("")).text(), d = JSON.parse(text) as BoardHome;
    expect([d.meetings.length, d.writtenOpen, d.accountsOpen]).toEqual([1, true, true]);
    expect(text).not.toContain("leak-me");
    answer = meeting();
    expect((await get(`/meeting/${MEET}`)).status).toBe(200);
    expect((await get("/meeting/a5AWK000001OTHERAA")).status).toBe(502);
    answer = { messages: [{ id: "a5FWK000001MESG1AA", text: "Hello", at: SEEN, seatId: S1, mine: false }], total: 1, seats: SEATS, roles: WHO };
    expect(((await (await get(`/chat?n=80&item=${ITEM}`)).json()) as BoardChat).messages).toHaveLength(1);
    expect(asked.map((a) => a.path)).toEqual(["", `/meeting/${MEET}`, "/meeting/a5AWK000001OTHERAA", `/chat?n=80&item=${ITEM}`]);
    asked = [];
    for (const p of ["?all=1", "/meeting/x", "/item/x", "/chat?n=0", "/chat?n=301", "/chat?who=1", `/chat?item=${ITEM}&meeting=${MEET}`, "/meeting/x/agenda.pdf"]) expect((await get(p)).status, p).toBe(400);
    expect(asked).toEqual([]);
  });

  it("passes on Salesforce's own reasons, and nothing else it says", async () => {
    refuse = [403, "forbidden"];
    expect((await get("")).status).toBe(403);
    refuse = [409, "no_quorum"];
    expect(await send("open", { id: MOT })).toEqual({ status: 409, body: { error: "no_quorum" } });
    refuse = [409, "SELECT Id FROM leak"];
    const r = await send("open", { id: MOT });
    expect([r.status >= 400, JSON.stringify(r.body).includes("leak")]).toEqual([true, false]);
    expect((await log()).map((x) => [x.action, x.outcome])).toEqual([["boardmeeting.open", "denied"], ["boardmeeting.open", "error"]]);
  });

  it("takes each step's own boxes and no others, and only from the app's pages", async () => {
    const good: [string, Record<string, unknown>][] = [
      ["meeting", { title: "Winter meeting", kind: "Quarterly", startsAt: SEEN, minutes: 60, agenda: newAgenda() }], ["status", { id: MEET, to: "Planned" }], ["attend", { id: MEET, seatId: S1, state: "Present", how: "Zoom" }], ["zoom", { id: MEET }],
      ["motion", { way: "Meeting", meetingId: MEET, itemId: ITEM, movedById: S1, secondedById: S2 }], ["vote", { id: MOT, seatId: S2, vote: "Abstain" }], ["close", { id: MOT }], ["withdraw", { id: MOT }], ["minutes", { id: MEET, out: true }], ["settle", { id: MOT, settled: true }],
      ["approved", { id: MEET, on: "2027-02-01", basis: "Motion" }], ["file", { id: MEET, url: "https://example.org/signed" }], ["consent", { id: MOT, url: "https://example.org/signed" }], ["item", { topic: "A new map", lane: "Discussion" }], ["agenda", { id: ITEM, meetingId: null }],
      ["assign", { id: ITEM, seatIds: [S1, S3], dueOn: "2027-01-20" }], ["task", { meetingId: MEET, what: "Ask the park", seatId: null, person: "Sam", dueOn: null }], ["done", { id: ITEM, done: true, answer: "Fine by me" }], ["drop", { id: ITEM }], ["outcome", { id: MOT, ownerId: null, dueOn: null }],
      ["account", { id: S1, contactId: PERSON, open: true }], ["say", { text: "Hello", itemId: ITEM, meetingId: null }],
    ];
    for (const [what, body] of good) expect(await send(what, body), what).toEqual({ status: 200, body: { id: MEET } });
    expect(asked.map((a) => a.path)).toEqual(good.map(([what]) => `/${what}`));
    // A step that can add a record carries this press's own key; the others don't.
    expect(asked.filter((a) => "saveKey" in a.body!).map((a) => a.path)).toEqual(["/meeting", "/motion", "/item", "/task", "/say"]);
    asked = [];
    for (const [what, body] of good) expect((await send(what, { ...body, extra: 1 })).status, what).toBe(400);
    for (const what of ["meeting", "motion", "item", "task", "say"]) expect((await send(what, good.find((g) => g[0] === what)![1], { key: null })).status, what).toBe(400);
    expect((await send("close", { id: MOT }, { write: false })).status).toBe(403);
    expect((await send("approve", { id: MOT })).status).toBe(404);
    expect((await send("vote", { id: MOT, seatId: S2, vote: "Signed" })).status).toBe(400);
    expect((await send("file", { id: MEET, url: "javascript:alert(1)" })).body.error).toBe("bad_link");
    expect((await send("say", { text: "x".repeat(MAX.says + 1) })).body.error).toBe("too_long");
    expect(asked).toEqual([]);
  });

  it("logs the record and the step, never a motion, a vote, a name or a message", async () => {
    await send("motion", { way: "Meeting", meetingId: MEET, wording: "RESOLVED, secret words", movedById: S1 });
    await send("vote", { id: MOT, seatId: S2, vote: "Against" });
    await send("say", { text: "secret words" });
    await send("status", { id: MEET, to: "Ended" });
    await send("account", { id: S1, contactId: PERSON, open: false });
    const rows = await log();
    expect(rows.map((x) => [x.action, x.detail])).toEqual([["boardmeeting.motion", null], ["boardmeeting.vote", null], ["boardmeeting.say", null], ["boardmeeting.status", "Ended"], ["boardmeeting.account", "closed"]]);
    expect(JSON.stringify(rows)).not.toMatch(/secret|Against|RESOLVED|003WK/);
  });

  it("opens no account and no written consent while its switch is off, and always lets an account be closed", async () => {
    expect([boardAccountsOpen(closed, BASE), boardWrittenOpen(closed, BASE), boardAccountsOpen(live, BASE), boardWrittenOpen(live, BASE)]).toEqual([false, false, true, true]);
    expect((await send("account", { id: S1, contactId: PERSON, open: true }, { e: closed })).body.error).toBe("accounts_off");
    expect((await send("motion", { way: "Written", wording: "x" }, { e: closed })).body.error).toBe("consent_off");
    expect(asked).toEqual([]);
    expect((await send("account", { id: S1, contactId: PERSON, open: false }, { e: closed })).status).toBe(200);
    // One already written can't be sent out for signatures either.
    answer = home({ written: [motion({ way: "Written", meetingId: null, state: "Draft", result: null, votes: [] })] });
    expect((await send("open", { id: MOT }, { e: closed })).body.error).toBe("consent_off");
    expect(asked.map((a) => a.path)).toEqual(["/account", ""]);
  });

  it("hands out the host's link only when asked, never logs it, and only Zoom's", async () => {
    answer = { id: MEET, url: "https://us06web.zoom.us/s/93000000001?zak=SECRETKEY", pass: "123456" };
    expect((await send("host", { id: MEET })).body).toEqual({ url: "https://us06web.zoom.us/s/93000000001?zak=SECRETKEY" });
    expect(JSON.stringify(await log())).not.toMatch(/SECRETKEY|zoom\.us/);
    answer = { id: MEET, url: "https://example.org/s/93000000001?zak=X" };
    expect((await send("host", { id: MEET })).status).toBe(502);
    expect((await send("room", { id: MEET })).body.error).toBe("call_off");
  });
});

describe("a guest's room for the board's Zoom", () => {
  it("joins as someone who isn't the host, and only from a join link", async () => {
    const on = makeEnv({ ZOOM_IN_APP: "1", ZOOM_SDK_KEY: "made-up-key", ZOOM_SDK_SECRET: "made-up-secret" }), who = { name: "Director One", email: "" };
    const room = await guestRoom(on, "https://us06web.zoom.us/j/93000000001?pwd=abc", who, "123456");
    expect(room).toMatchObject({ meeting: "93000000001", pass: "123456", name: "Director One", tk: "", zak: "" });
    expect((JSON.parse(atob(room!.signature.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { role: number }).role).toBe(0);
    expect(await guestRoom(on, "https://us06web.zoom.us/s/93000000001?zak=HOST", who, "")).toBeNull();
    expect(await guestRoom(makeEnv({ ZOOM_IN_APP: "0" }), "https://us06web.zoom.us/j/93000000001", who, "")).toBeNull();
  });
});

describe("one made-up meeting, from its first draft to approved minutes", () => {
  const e = makeEnv({ DEV_MOCK: "1", APP_ORIGIN: LOCAL }), B = "/api/member/board";
  let cookie = "", n = 0;
  const staffGet = async <T>(path: string) => { const r = await call(e, `${LOCAL}/api/board-meetings${path}`, { cookie }); expect(r.status, path).toBe(200); return r.json<T>(); };
  const staff = async (what: string, body: unknown) => {
    const r = await call(e, `${LOCAL}/api/board-meetings/${what}`, { method: "POST", cookie, write: true, headers: { "X-WCF-Save": `press-${String(++n).padStart(16, "0")}` }, body: JSON.stringify(body) });
    const b = await r.json<{ id?: string; error?: string }>();
    return r.status === 200 ? b.id! : `${r.status} ${b.error}`;
  };
  const director = async (k: number) => { const b = new Browser(e, LOCAL); await b.go(`/api/member/sample/board/${k}`); return b; };
  const act = async (b: Browser, what: string, body: unknown) => { const r = await b.go(`${B}/${what}`, { body, headers: { "X-WCF-Save": `press-${String(++n).padStart(16, "0")}` } }), d = await r.json<{ ok?: boolean; error?: string }>(); return r.status === 200 ? "ok" : `${r.status} ${d.error}`; };
  const read = async <T>(b: Browser, path: string) => { const r = await b.go(`${B}${path}`); return r.status === 200 ? r.json<T>() : ((await r.json<{ error: string }>()).error as unknown as T); };
  const refOf = async (b: Browser, title: string) => (await read<BoardHome>(b, "")).meetings.find((m) => m.title === title)?.id;
  beforeEach(async () => { resetBoardMeetings(); n = 0; cookie = cookieFrom(await call(e, `${LOCAL}/auth/login`)); });

  it("runs, votes and approves, and nobody votes who shouldn't", async () => {
    const [one, two, three, trustee] = [await director(1), await director(2), await director(3), await director(4)];
    const h = await staffGet<BoardHome>(""), [s1, s2, s3, s4] = h.seats.map((s) => s.id), last = h.meetings.find((m) => m.minutesStatus === "With the board")!;
    const id = await staff("meeting", { title: "Test meeting", kind: "Special", startsAt: new Date(Date.now() + 600_000).toISOString(), minutes: 30, agenda: newAgenda() });
    expect(await refOf(two, "Test meeting")).toBeUndefined(); // a draft is for whoever runs the board
    expect(await refOf(one, "Test meeting")).toBeTruthy();
    expect(await staff("status", { id, to: "Planned" })).toBe(id);
    expect(await act(one, "plan", { ref: await refOf(one, "Test meeting"), plan: "Coming" })).toBe("ok");
    expect(await staff("zoom", { id })).toBe(id);
    expect(await staff("status", { id, to: "In session" })).toBe(id);
    expect(await act(two, "here", { ref: await refOf(two, "Test meeting") })).toBe("ok");
    const mo = await staff("motion", { way: "Meeting", meetingId: id, wording: "RESOLVED, that the club walks on Saturdays.", movedById: s1, secondedById: s2 });
    expect(await staff("open", { id: mo })).toBe("409 no_quorum");
    for (const [seatId, state] of [[s1, "Present"], [s2, "Present"], [s3, "Absent"], [s4, "Present"]]) expect(await staff("attend", { id, seatId, state, how: null })).toBe(id);
    expect(await staff("open", { id: mo })).toBe(mo);
    const open = async (b: Browser) => (await read<MeetingFull>(b, `/meeting/${await refOf(b, "Test meeting")}`)).motions.find((x) => x.state === "Open")!;
    expect(await act(one, "vote", { ref: (await open(one)).id, vote: "For" })).toBe("ok");
    expect((await open(two)).votes).toEqual([]); // who has answered shows, how doesn't
    expect((await open(two)).answered).toHaveLength(1);
    expect(await act(three, "vote", { ref: (await open(three)).id, vote: "For" })).toBe("409 not_present");
    expect(await act(trustee, "vote", { ref: (await open(trustee)).id, vote: "For" })).toBe("409 not_a_voter");
    expect(await staff("vote", { id: mo, seatId: s1, vote: "Against" })).toBe("409 voted_already");
    expect(await staff("close", { id: mo })).toBe("409 votes_missing");
    expect(await staff("vote", { id: mo, seatId: s2, vote: "Against" })).toBe(mo);
    expect(await staff("close", { id: mo })).toBe(mo);
    const closed = (await staffGet<MeetingFull>(`/meeting/${id}`)).motions[0];
    expect([closed.result, closed.for, closed.against, closed.needed]).toEqual(["Not carried", 1, 1, 2]);
    // Approving earlier minutes is a vote like any other, and it approves them only when it carries.
    const ok = await staff("motion", { way: "Meeting", meetingId: id, minutesOfId: last.id, wording: "RESOLVED, that the minutes are approved.", movedById: s1, secondedById: s2 });
    expect(await staff("open", { id: ok })).toBe(ok);
    for (const b of [one, two]) expect(await act(b, "vote", { ref: (await open(b)).id, vote: "For" })).toBe("ok");
    expect(await staff("close", { id: ok })).toBe(ok);
    expect((await staffGet<MeetingFull>(`/meeting/${last.id}`)).minutesStatus).toBe("Approved");
    // Its own minutes stay the Secretary's draft until they are sent.
    expect(await staff("status", { id, to: "Ended" })).toBe(id);
    expect((await one.go(`${B}/meeting/${await refOf(one, "Test meeting")}/minutes.pdf`)).status).toBe(200);
    expect((await (await two.go(`${B}/meeting/${await refOf(two, "Test meeting")}/minutes.pdf`)).json<{ error: string }>()).error).toBe("minutes_not_out");
    expect(await staff("minutes", { id, out: true })).toBe(id);
    expect(await act(one, "reply", { ref: await refOf(one, "Test meeting"), version: 1, answer: "Looks right", note: null })).toBe("ok");
    expect((await staffGet<MeetingFull>(`/meeting/${id}`)).minutesStatus).toBe("With the board"); // looking right is no approval
  });

  const step = async (b: Browser, what: string, body: unknown) => {
    const r = await b.go(`${B}/run/${what}`, { body, headers: { "X-WCF-Save": `press-${String(++n).padStart(16, "0")}` } }), d = await r.json<{ id?: string; url?: string; error?: string }>();
    return r.status === 200 ? d.url ?? d.id! : `${r.status} ${d.error}`;
  };
  it("is run by the Chair and the Secretary from their own pages, each within their office, and by nobody else", async () => {
    const [chair, two, sec, trustee] = [await director(1), await director(2), await director(3), await director(4)];
    const f = { title: "Their meeting", kind: "Special", startsAt: new Date(Date.now() + 600_000).toISOString(), minutes: 30, agenda: newAgenda() };
    for (const b of [two, trustee]) expect(await step(b, "meeting", f)).toBe("403 forbidden");
    const id = await step(chair, "meeting", f);
    expect(id).toBe(await refOf(chair, "Their meeting"));
    expect(await step(chair, "status", { id, to: "Planned" })).toBe(id);
    // A ref is its own member's: another's, a seat's short key and a Salesforce id are all refused before anything is asked.
    for (const bad of [id, "s1", "a0XSAMPLE8800001"]) expect(await step(sec, "status", { id: bad, to: "Cancelled" })).toBe("409 changed");
    expect(await step(chair, "status", { id, to: "In session" })).toBe(id);
    const m = async (b: Browser) => read<MeetingFull>(b, `/meeting/${await refOf(b, "Their meeting")}`);
    const c = await m(chair), s = await m(sec), t = await m(two);
    expect([t.seats[0].id, JSON.stringify([c, s, t]).includes("personId")]).toEqual(["s1", false]);
    for (const k of [0, 1, 2]) expect(await step(chair, "attend", { id, seatId: c.seats[k].id, state: "Present", how: null })).toBe(id);
    expect(await step(two, "attend", { id: t.id, seatId: t.seats[1].id, state: "Present", how: null })).toBe("409 changed");
    expect(await step(two, "status", { id: t.id, to: "Ended" })).toBe("403 forbidden");
    const mo = await step(sec, "motion", { way: "Meeting", meetingId: s.id, wording: "RESOLVED, that the club walks on Sundays.", movedById: s.seats[0].id, secondedById: s.seats[1].id });
    expect(await step(sec, "open", { id: mo })).toBe(mo);
    const open = async (b: Browser) => (await m(b)).motions.find((x) => x.state === "Open")!.id;
    expect(await act(chair, "vote", { ref: await open(chair), vote: "For" })).toBe("ok");
    expect(await step(sec, "vote", { id: mo, seatId: s.seats[2].id, vote: "For" })).toBe("409 own_vote");
    expect(await step(chair, "vote", { id: await open(chair), seatId: c.seats[1].id, vote: "For" })).toBe("403 forbidden");
    expect(await step(sec, "vote", { id: mo, seatId: s.seats[1].id, vote: "For" })).toBe(mo);
    expect(await step(chair, "close", { id: await open(chair) })).toBe("409 votes_missing");
    expect(await act(sec, "vote", { ref: mo, vote: "Against" })).toBe("ok");
    expect(await step(chair, "close", { id: await open(chair) })).toMatch(/^[\w-]{60,}$/);
    expect(await step(chair, "status", { id, to: "Ended" })).toBe(id);
    const waits = async (b: Browser) => (await read<BoardMe>(b, "/me")).mine.filter((x) => x.title === "Their meeting").map((x) => x.kind);
    expect([await waits(chair), await waits(sec), await waits(two)]).toEqual([["write"], ["write"], []]);
    expect(await step(chair, "minutes", { id, out: true })).toBe(id);
    expect(await act(two, "reply", { ref: t.id, version: 1, answer: "Correction", note: "It was a Sunday." })).toBe("ok");
    expect([await waits(chair), (await m(chair)).replies.length, (await m(trustee)).replies.length]).toEqual([["minutes", "correct"], 1, 0]);
    // Approving elsewhere, filing and the outcome are the Secretary's.
    const ok = { on: todayEt(), basis: "The next meeting, on paper" };
    expect(await step(chair, "approved", { id, ...ok })).toBe("403 forbidden");
    expect(await step(sec, "approved", { id: s.id, ...ok })).toBe(s.id);
    expect([await waits(chair), await waits(sec)]).toEqual([[], ["file"]]);
    expect(await step(chair, "file", { id, url: "https://example.org/minutes" })).toBe("403 forbidden");
    expect(await step(sec, "file", { id: s.id, url: "https://example.org/minutes" })).toBe(s.id);
  });

  it("lets the Chair ask staff for Zoom, which waits on staff until it is set up", async () => {
    const chair = await director(1), two = await director(2);
    const id = await step(chair, "meeting", { title: "Their meeting", kind: "Special", startsAt: new Date(Date.now() + 600_000).toISOString(), minutes: 30, agenda: newAgenda() });
    expect(await step(chair, "status", { id, to: "Planned" })).toBe(id);
    const m = () => read<MeetingFull>(chair, `/meeting/${id}`);
    const waits = async () => (await (await call(e, `${LOCAL}/api/todo`, { cookie })).json<{ items: { area: string; title: string; detail: string | null; href: string }[] }>()).items.filter((x) => x.area === "boardMeetings" && x.title === "Their meeting");
    expect([(await m()).zoomAsked, await waits()]).toEqual([false, []]);
    expect(await step(two, "zoom", { id: await refOf(two, "Their meeting") })).toBe("403 forbidden");
    expect(await step(chair, "zoom", { id })).toBe(id);
    expect([(await m()).zoomAsked, (await m()).zoom]).toEqual([true, false]);
    const [w] = await waits(), raw = (await staffGet<BoardHome>("")).meetings.find((x) => x.title === "Their meeting")!.id;
    expect(w).toMatchObject({ detail: "The Chair or the Secretary asked for Zoom to be set up, or given a new time", href: `/board/meeting/${raw}` });
    expect(await staff("zoom", { id: raw })).toBe(raw);
    expect([(await m()).zoomAsked, (await m()).zoom, await waits()]).toEqual([false, true, []]);
    expect(await step(chair, "zoom", { id })).toBe("409 bad_change");
    for (const what of ["host", "room"]) expect(await step(chair, what, { id })).toBe("404 not_found");
  });

  it("shows a director their own photo by its own address, and right letters where there is none", async () => {
    const { facePhoto } = (await Object.values(import.meta.glob("../src/member/BoardMine.tsx"))[0]!()) as { facePhoto: (p: { photo: string | null; mine: boolean }) => string | null };
    expect([facePhoto({ photo: "sealed", mine: true }), facePhoto({ photo: "sealed", mine: false }), facePhoto({ photo: null, mine: true })]).toEqual(["/api/member/photo", "/api/member/photo/of/sealed", null]);
    expect(["Sample Director One", "Wren (Birdie) Walker", "Wren Walker, J.D.", "Wren Walker (sample)", "Sam R.", "Wren"].map(initials)).toEqual(["SO", "WW", "WW", "WW", "SR", "W"]);
  });

  it("offers Zoom inside the page only once it is set up", async () => {
    const { createElement } = await import("react"), { renderToStaticMarkup } = await import("react-dom/server.edge" as string) as { renderToStaticMarkup: (x: unknown) => string };
    const { Now } = (await Object.values(import.meta.glob("../src/member/BoardPages.tsx"))[0]!()) as { Now: Parameters<typeof createElement>[0] };
    const draw = (zoom: boolean) => renderToStaticMarkup(createElement(Now, { m: { ...meeting({ status: "In session", zoom, zoomPass: null }), roles: WHO, callHere: true }, runs: false, join: null, load: async () => undefined, call: false, onCall: () => undefined } as object));
    expect([draw(false).includes("Join Zoom here"), draw(true).includes("Join Zoom here")]).toEqual([false, true]);
  });

  it("keeps each director's own record, and lets them write their own bio", async () => {
    const one = await director(1), two = await director(2), home = await read<BoardHome>(one, "");
    expect([home.me?.name, home.me?.title, home.me?.mine, home.me?.bio]).toEqual(["Sample Director One", "President & Founder", true, null]);
    const mine = await read<BoardYours>(two, "/yours");
    expect(mine.votes.every((v) => v.wording && v.vote)).toBe(true);
    expect(await act(two, "bio", { bio: "Counts the laces twice." })).toBe("ok");
    const folk = (await read<BoardPeople>(one, "/people")).people;
    expect(folk.find((p) => p.name === "Sample Director Two")).toMatchObject({ bio: "Counts the laces twice.", title: "Treasurer", mine: false });
    // The Chair changes anyone's from the same page.
    expect(await act(one, "run/about", { id: folk[1].id, title: "Keeper of the accounts", bio: null })).toBe("ok");
    expect((await read<BoardHome>(two, "")).me).toMatchObject({ title: "Keeper of the accounts" });
    expect((await staffGet<BoardPeople>("/people")).people.map((p) => [p.title, p.photo])).toEqual([["President & Founder", null], ["Keeper of the accounts", null], [null, null], [null, null]]);
  });

  it("invites someone to their account only after showing where the email goes, in words written for the board", async () => {
    for (const t of ["members", "member_invites", "outbox"]) await env.DB.exec(`DELETE FROM ${t}`);
    const anyone = "003SAMPLE0000004"; // someone made up who has an email address on file
    await staff("account", { id: (await staffGet<BoardHome>("")).seats[1].id, contactId: anyone, open: true });
    const d = await staffGet<BoardHome>(""), s = d.seats[1], invite = async (body: unknown) => { const r = await call(e, `${LOCAL}/api/board-meetings/invite`, { method: "POST", cookie, write: true, body: JSON.stringify(body) }); return { status: r.status, body: await r.json<Record<string, unknown>>() }; };
    expect(s.account).toEqual({ state: "none", since: null });
    expect((await invite({ id: d.seats[3].id, confirm: true, title: "x" })).status).toBe(400);
    const look = await invite({ id: s.id, confirm: false }), to = String(look.body.to);
    expect([look.status, to.includes("@"), (await mails(e)).filter((m) => m.to === to)]).toEqual([200, true, []]);
    const sent = await invite({ id: s.id, confirm: true });
    expect([sent.status, (sent.body.account as { state: string }).state, (sent.body.account as { reminders: { end: string } }).reminders.end]).toEqual([200, "invited", "staff"]);
    const [m] = (await mails(e)).filter((x) => x.to === to);
    expect(m.subject).toBe("Your Warriors Choice Foundation board account");
    expect(m.text).toMatch(/Hello Sample,[\s\S]*set up for you as Treasurer[\s\S]*Open Board in the menu[\s\S]*Your code: \d{6}/);
    expect(m.text).toContain("988");
    expect(m.text).not.toMatch(/Resiliency|service dog/i);
    expect((await staffGet<BoardHome>("")).seats[1].account?.state).toBe("invited");
    // Not before their pages are open.
    await staff("account", { id: s.id, contactId: s.personId, open: false });
    expect(await invite({ id: s.id, confirm: false })).toEqual({ status: 409, body: { error: "pages_closed" } });
  });

  it("never opens an account from a board member's own pages, and names staff to the Secretary alone", async () => {
    const [chair, two, sec] = [await director(1), await director(2), await director(3)], seats = (await read<BoardHome>(sec, "")).seats;
    for (const b of [chair, two, sec]) for (const what of ["account", "say", "nothing", "toString"]) expect(await step(b, what, { id: seats[1].id, contactId: null, open: false }), what).toBe("404 not_found");
    const owners = (await read<{ owners: { id: string; name: string }[] }>(sec, "/owners")).owners;
    expect(owners.length).toBeGreaterThan(1);
    expect(owners.every((o) => Object.keys(o).sort().join() === "id,name" && !o.id.startsWith("005"))).toBe(true);
    for (const b of [chair, two]) expect(await read(b, "/owners")).toBe("forbidden");
  });

  it("puts a written consent in effect only with every director's own signature", async () => {
    const [one, two, three, trustee] = [await director(1), await director(2), await director(3), await director(4)];
    const out = async (b: Browser) => (await read<BoardHome>(b, "")).written.find((x) => x.state === "Open")!;
    const sign = async (b: Browser, more: Record<string, unknown> = {}) => act(b, "sign", { ref: (await out(b)).id, version: CONSENT_VERSION, yes: true, name: "Sample Signature", ...more });
    expect(await sign(one, { version: "2020-01-01" })).toBe("409 changed");
    expect(await sign(one, { name: null })).toBe("400 bad_details");
    expect(await sign(trustee)).toBe("409 not_a_voter");
    expect(await sign(one)).toBe("ok");
    expect(await out(two)).toMatchObject({ state: "Open", inOffice: 3 });
    expect(await sign(three)).toBe("ok");
    const h = await staffGet<BoardHome>(""), done = h.written.find((x) => x.result)!;
    expect([done.result, done.votes.length]).toEqual(["Carried", 3]);
    expect(whereItStands((await staffGet<ItemFull>(`/item/${done.itemId}`)))).toEqual({ stage: "carried", words: "Signed by every director, signed record not filed yet" });
    expect(await staff("outcome", { id: done.id, ownerId: null, dueOn: null })).toBe("409 record_not_filed");
    expect(await staff("consent", { id: done.id, url: "https://example.org/signed" })).toBe(done.id);
    expect(await staff("outcome", { id: done.id, ownerId: null, dueOn: null })).toBe(done.itemId);
    expect(CONSENT_WORDS).toMatch(/My name typed here is my signature/);
  });

  it("closes someone's pages at once, and tells anyone else only that they aren't on the board", async () => {
    const one = await director(1), h = await staffGet<BoardHome>(""), other = new Browser(e, LOCAL);
    expect((await read<BoardMe>(one, "/me")).onBoard).toBe(true);
    expect(await staff("account", { id: h.seats[0].id, contactId: h.seats[0].personId, open: false })).toBe(h.seats[0].id);
    expect(await read<BoardMe>(one, "/me")).toEqual({ onBoard: false, mine: [] });
    await other.go("/api/member/sample/graduate");
    for (const b of [one, other]) {
      for (const p of ["", "/chat/60"]) { const r = await b.go(`${B}${p}`); expect([r.status, await r.json()], p).toEqual([403, { error: "not_on_board" }]); }
      expect(await act(b, "say", { text: "hello" })).toBe("403 not_on_board");
    }
    expect(BOARD_NO.not_on_board).not.toMatch(/director|seat/i);
  });
});
