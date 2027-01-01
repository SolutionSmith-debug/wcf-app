// Board meetings, the staff side (/api/board-meetings; Seth, Dec 31 2026): meetings with their agenda and minutes, votes, written consents,
// review items and who is asked to look at them, action items, the board's chat, and whose account opens a seat's pages.
//
//   GET  /  /meeting/:id  /item/:id  /chat[?n=&item=&meeting=]
//   GET  /meeting/:id/agenda.pdf  /meeting/:id/minutes.pdf
//   POST /:what               one step (STEPS below says what each takes); the page reads itself again after it
//   POST /room {id}           the meeting's Zoom inside the app, as host (class-call.ts; off unless ZOOM_IN_APP is "1")
//
// Runs as the signed-in staff member through WCF_AppBoardMeetings: the Board Secretary and the Chair, and a board responder who only
// reads. WCF_BoardMeetings (Salesforce) alone says what counts. NOBODY VOTES OR SIGNS HERE: a staff login can be shared, and a vote is a
// director's own (member-board.ts). The Secretary can type in a vote said out loud in a meeting, marked as such, and never a signature.
// Zoom is called by Salesforce. The host link is asked for when someone presses Start and is never logged or kept. Nothing here sends an
// email. The activity log gets the record and the step: never a motion, a vote, a name, a note or a message. Never an agent tool.

import { Hono } from "hono";
import {
  ATTENDANCE, BOARD_NO, HOWS, ITEM_LANES, MAX, MEETING_KINDS, MEETING_STATUSES, VOTES, WAYS, firstName, seatTitle, type BoardHome, type MeetingFull, type Seat,
} from "../src/lib/board-meetings";
import { accountStatus, invitePerson } from "./accounts";
import { agendaPdf, minutesPdf, pdfFile } from "./board-meeting-pdf";
import { agendaOf, clean, dayOf, linkOf, maybe, obj, oneOf, rid, several, shapeChat, shapeHome, shapeItem, shapeMeeting, shapePeople, theId, timeOf, whole, words, yes } from "./board-meetings-data";
import { sampleBoardRead, sampleBoardSave } from "./board-meetings-sample";
import { boardAccountsOpen, boardWrittenOpen } from "./board-open";
import { callOpen, roomFor } from "./class-call";
import { useMock } from "./data";
import { handleSfError, jsonObject, requireAppWrite, requireSession, validId, type C } from "./guard";
import { hostLink } from "./run-class";
import { APEX_BASE, SalesforceError, apex } from "./salesforce";
import { saveKey } from "./save-key";
import { audit } from "./session";
import type { Env, Vars } from "./types";

export const boardMeetings = new Hono<{ Bindings: Env; Variables: Vars }>();
boardMeetings.use("*", requireSession);

const mock = (c: C) => useMock(c.env, c.req.url);
const PATH = "/board-meetings";
/** Salesforce waits for Zoom before it answers these two. */
export const ZOOM_MS = 40_000;
const read = (c: C, path: string, query?: Record<string, string>) => apex<unknown>(c.env, c.get("session"), "GET", `${PATH}${path}`, query);

/** The words for what Salesforce refused, or null when it isn't one of its own reasons. */
export const boardRefusal = (e: unknown): string | null => (e instanceof SalesforceError && e.apexCode && Object.hasOwn(BOARD_NO, e.apexCode) ? e.apexCode : null);
async function answer(c: C, get: () => Promise<Response> | Response): Promise<Response> {
  try {
    return await get();
  } catch (e) {
    const no = boardRefusal(e);
    return no ? c.json({ error: no }, 409) : handleSfError(c, e);
  }
}
const plain = (c: C) => !c.req.url.includes("?");

// ── reading ──────────────────────────────────────────────────────────────────

boardMeetings.get("/", async (c) => {
  if (!plain(c)) return c.json({ error: "bad_request" }, 400);
  return answer(c, async () => c.json(await withAccounts(c, shapeHome(mock(c) ? sampleBoardRead("home", null) : await read(c, ""), { written: boardWrittenOpen(c.env, c.req.url), accounts: boardAccountsOpen(c.env, c.req.url) }))));
});
const oneMeeting = async (c: C, id: string): Promise<MeetingFull> => shapeMeeting(mock(c) ? sampleBoardRead("meeting", null, { id }) : await read(c, `/meeting/${id}`), id, callOpen(c.env));
boardMeetings.get("/meeting/:id", async (c) => {
  const id = c.req.param("id");
  return !validId(c, id) || !plain(c) ? c.json({ error: "bad_request" }, 400) : answer(c, async () => c.json(await oneMeeting(c, id)));
});
for (const what of ["agenda", "minutes"] as const) {
  boardMeetings.get(`/meeting/:id/${what}.pdf`, async (c) => {
    const id = c.req.param("id") ?? "";
    if (!validId(c, id) || !plain(c)) return c.json({ error: "bad_request" }, 400);
    return answer(c, async () => {
      const m = await oneMeeting(c, id), s = c.get("session");
      const file = pdfFile(what === "agenda" ? agendaPdf(m) : minutesPdf(m), `WCF-board-${what}-${m.ref}.pdf`);
      await audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `boardmeeting.${what}_pdf`, recordId: id, outcome: "ok" });
      return file;
    });
  });
}
boardMeetings.get("/item/:id", async (c) => {
  const id = c.req.param("id");
  return !validId(c, id) || !plain(c) ? c.json({ error: "bad_request" }, 400) : answer(c, async () => c.json(shapeItem(mock(c) ? sampleBoardRead("item", null, { id }) : await read(c, `/item/${id}`), id)));
});
/** How many messages back: 60 to start with, 300 at most. */
export const chatCount = (x: string | null): number | null => (x === null ? 60 : /^\d{1,3}$/.test(x) && Number(x) >= 1 && Number(x) <= 300 ? Number(x) : null);
boardMeetings.get("/chat", async (c) => {
  const q = new URL(c.req.url).searchParams, n = chatCount(q.get("n")), item = q.get("item"), meeting = q.get("meeting");
  if (!n || [...q.keys()].some((k) => !["n", "item", "meeting"].includes(k)) || (item && !validId(c, item)) || (meeting && !validId(c, meeting)) || (item && meeting)) return c.json({ error: "bad_request" }, 400);
  return answer(c, async () => c.json(shapeChat(mock(c) ? sampleBoardRead("chat", null, { n, item: item ?? undefined, meeting: meeting ?? undefined })
    : await read(c, "/chat", { n: String(n), ...(item ? { item } : {}), ...(meeting ? { meeting } : {}) }))));
});

// ── one step ─────────────────────────────────────────────────────────────────

type Specs = Parameters<typeof clean>[1];
const id: Specs = { id: theId };
const MEETING: Specs = {
  title: words(MAX.title), kind: oneOf(MEETING_KINDS), startsAt: maybe(timeOf), minutes: maybe(whole(5, 1440)), place: words(MAX.place), presidingId: maybe(theId), recorder: words(MAX.name), noticeOn: maybe(dayOf), noticeHow: words(MAX.noticeHow),
  noticeRecord: maybe(linkOf), guests: words(MAX.guests), nextAt: maybe(timeOf), minutesBy: words(MAX.name), quorumNeeded: maybe(whole(1, 200)), quorumBasis: words(MAX.basis), agenda: agendaOf,
};
const ITEM: Specs = {
  topic: words(MAX.topic), lane: oneOf(ITEM_LANES), sponsor: words(MAX.sponsor), neededBy: maybe(dayOf), requestedOutcome: words(MAX.outcome, true), recommendation: words(MAX.long, true), alternatives: words(MAX.long, true), impact: words(MAX.long, true),
  evidenceUrl: maybe(linkOf), wording: words(MAX.wording, true),
};
const MOTION: Specs = {
  itemId: maybe(theId), minutesOfId: maybe(theId), wording: words(MAX.wording, true), movedById: maybe(theId), secondedById: maybe(theId), setNeeded: maybe(whole(1, 200)), neededWhy: words(MAX.why), dueOn: maybe(dayOf),
};
/** What each step takes: must be there, may be there. key: it can add a record, so it needs this press's own key. The Chair's and Secretary's own pages go by the same list (member-board.ts). */
export const STEPS: Record<string, { must: Specs; may?: Specs; key?: true }> = {
  meeting: { must: {}, may: { ...id, seen: words(40), ...MEETING }, key: true },
  status: { must: { ...id, to: oneOf(MEETING_STATUSES) } },
  attend: { must: { ...id, seatId: theId, state: oneOf(ATTENDANCE), how: maybe(oneOf(HOWS)) } },
  zoom: { must: id },
  host: { must: id },
  motion: { must: {}, may: { ...id, way: oneOf(WAYS), meetingId: maybe(theId), ...MOTION }, key: true },
  open: { must: id },
  vote: { must: { ...id, seatId: theId, vote: oneOf(VOTES) } },
  close: { must: id },
  withdraw: { must: id },
  minutes: { must: { ...id, out: yes } },
  settle: { must: { ...id, settled: yes } },
  approved: { must: { ...id, on: dayOf, basis: words(MAX.basis) } },
  file: { must: { ...id, url: linkOf } },
  consent: { must: { ...id, url: linkOf } },
  item: { must: {}, may: { ...id, ...ITEM }, key: true },
  agenda: { must: { ...id, meetingId: maybe(theId) } },
  assign: { must: { ...id, seatIds: several(50), dueOn: maybe(dayOf) } },
  task: { must: { what: words(MAX.what), seatId: maybe(theId), person: words(MAX.name), dueOn: maybe(dayOf) }, may: { ...id, meetingId: theId }, key: true },
  done: { must: { ...id, done: yes }, may: { answer: words(MAX.says, true) } },
  drop: { must: id },
  outcome: { must: { ...id, ownerId: maybe(theId), dueOn: maybe(dayOf) } },
  account: { must: { ...id, contactId: maybe(theId), open: yes } },
  about: { must: { ...id, title: words(MAX.seatTitle), bio: words(MAX.bio, true) } },
  say: { must: { text: words(MAX.says, true) }, may: { itemId: maybe(theId), meetingId: maybe(theId) }, key: true },
};
/** The page told why, before anything goes to Salesforce: a box that was too long, or a link that isn't one. */
export function why(b: Record<string, unknown> | null): string {
  if (b && ["noticeRecord", "evidenceUrl", "url"].some((k) => typeof b[k] === "string" && linkOf(b[k]) !== b[k])) return "bad_link";
  if (b && Object.values(b).some((v) => typeof v === "string" && v.length > 255)) return "too_long";
  return "bad_details";
}

/** Runs one step as this person and writes it down: the record and the step, never what was in it. */
async function run(c: C, what: string, body: Record<string, unknown>, detail?: string): Promise<Record<string, unknown>> {
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", record: string | null, said?: string) =>
    audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: `boardmeeting.${what}`, recordId: record, outcome, detail: [detail, said].filter(Boolean).join(": ") || undefined });
  try {
    const got = obj(mock(c) ? sampleBoardSave(what, body) : await apex<unknown>(c.env, s, "POST", `${PATH}/${what}`, undefined, body, APEX_BASE, what === "zoom" || what === "host" ? ZOOM_MS : undefined));
    await log("ok", rid(got.id) ?? rid(body.id));
    return got;
  } catch (e) {
    const no = boardRefusal(e);
    await log(no || (e instanceof SalesforceError && e.code === "forbidden") ? "denied" : "error", rid(body.id), no ?? (e instanceof SalesforceError ? e.code : "error"));
    throw e;
  }
}
/** A seat's own account: whether they have one, or an invitation is out. For whoever runs the board, where accounts are set up. */
async function withAccounts(c: C, h: BoardHome): Promise<BoardHome> {
  if (!c.env.MEMBER_KEY || !(h.roles.secretary || h.roles.chair)) return h;
  const seats = await Promise.all(h.seats.map(async (s): Promise<Seat> => {
    if (!s.active || !s.personId) return s;
    const { state, since } = await accountStatus(c.env, s.personId);
    return { ...s, account: { state, since } };
  }));
  return { ...h, seats };
}
/**
 * The invitation to an account for someone on the board, once their pages are open (Seth, Dec 31 2026: "personalized"). One person, one press, by
 * the Secretary: it goes to the email address on their own record, and the daily reminders never follow it.
 */
boardMeetings.post("/invite", requireAppWrite, async (c) => {
  const b = clean(await jsonObject(c), id, { confirm: yes });
  if (!b || !plain(c)) return c.json({ error: "bad_details" }, 400);
  if (!c.env.MEMBER_KEY) return c.json({ error: "not_set_up" }, 503);
  if (!boardAccountsOpen(c.env, c.req.url)) return c.json({ error: "accounts_off" }, 409);
  return answer(c, async () => {
    const h = shapeHome(mock(c) ? sampleBoardRead("home", null) : await read(c, ""), { written: false, accounts: true }), s = h.seats.find((x) => x.id === b.id);
    if (!h.roles.secretary) return c.json({ error: "forbidden" }, 403);
    if (!s?.active || !s.open || !s.personId) return c.json({ error: "pages_closed" }, 409);
    return invitePerson(c, s.personId, b.confirm === true, { person: firstName(s.name), title: s.title ?? seatTitle(s), runs: s.office === "Chair" || s.office === "Secretary" ? s.office : null });
  });
});
boardMeetings.get("/people", async (c) => {
  if (!plain(c)) return c.json({ error: "bad_request" }, 400);
  return answer(c, async () => { const raw = mock(c) ? sampleBoardRead("people", null) : await read(c, "/people"); return c.json({ people: shapePeople(raw) }); });
});

/** A step's own small print in the log: which way, never what about. */
export const small = (what: string, b: Record<string, unknown>): string | undefined =>
  what === "status" ? String(b.to) : what === "attend" ? String(b.state) : what === "minutes" ? (b.out ? "sent to the board" : "taken back") : what === "settle" ? (b.settled ? "settled" : "open again") : what === "done" ? (b.done ? "done" : "open again") : what === "account" ? (b.open ? "opened" : "closed") : undefined;

/** The meeting's Zoom inside the page, as its host (class-call.ts). The key goes to this browser for this call only. */
boardMeetings.post("/room", requireAppWrite, async (c) => {
  if (!callOpen(c.env)) return c.json({ error: "call_off" }, 409);
  const b = clean(await jsonObject(c), id);
  if (!b) return c.json({ error: "bad_request" }, 400);
  return answer(c, async () => {
    const got = await run(c, "host", b, "in the app"), url = hostLink(got.url), pass = typeof got.pass === "string" && /^[\x21-\x7e]{1,64}$/.test(got.pass) ? got.pass : "";
    const room = url && await roomFor(c.env, url, "host", { name: c.get("session").displayName, email: "" }, pass);
    if (!room) throw new SalesforceError("upstream", "no host link");
    return c.json(room);
  });
});
boardMeetings.post("/:what", requireAppWrite, async (c) => {
  const what = c.req.param("what");
  if (!Object.hasOwn(STEPS, what) || !plain(c)) return c.json({ error: "not_found" }, 404);
  const step = STEPS[what], sent = await jsonObject(c), b = clean(sent, step.must, step.may), key = saveKey(c);
  if (!b) return c.json({ error: why(sent) }, 400);
  if (step.key && !b.id && !key) return c.json({ error: "bad_request" }, 400);
  if (what === "account" && b.open && !boardAccountsOpen(c.env, c.req.url)) return c.json({ error: "accounts_off" }, 409);
  if (what === "motion" && b.way === "Written" && !boardWrittenOpen(c.env, c.req.url)) return c.json({ error: "consent_off" }, 409);
  return answer(c, async () => {
    // One already written stays closed to signatures while the switch is off.
    if (what === "open" && !boardWrittenOpen(c.env, c.req.url)) {
      const home = shapeHome(mock(c) ? sampleBoardRead("home", null) : await read(c, ""), { written: false, accounts: false });
      if (home.written.some((x) => x.id.slice(0, 15) === String(b.id).slice(0, 15))) return c.json({ error: "consent_off" }, 409);
    }
    const got = await run(c, what, step.key ? { ...b, saveKey: key } : b, small(what, b));
    if (what === "host") {
      const url = hostLink(got.url);
      if (!url) throw new SalesforceError("upstream", "no host link");
      return c.json({ url });
    }
    return c.json({ id: rid(got.id) });
  });
});
