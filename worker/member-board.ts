// The board's own pages: /api/member/board/* (Seth, Dec 31 2026: "voting privileges", "front end board user accounts").
//
//   GET  /me                        on the board or not, and what waits on them
//   GET  /people                    who is on the board: name, title, bio, photo        /yours   their own votes, meetings and tasks
//   GET  /  /meeting/:ref  /item/:ref  /chat/:n  /meeting/:ref/chat  /item/:ref/chat  /meeting/:ref/agenda.pdf  /meeting/:ref/minutes.pdf
//   POST /plan {ref, plan}  /here {ref}  /vote {ref, vote}  /sign {ref, version, yes, name}  /reply {ref, version, answer, note}
//        /done {ref, done, answer}  /bio {bio}  /say {text, item, meeting}  /seen {at}  /room {ref}
//   For the Chair and the Secretary, who run the board's meetings from here too (Seth, same day: "Chair and Secretary run them"):
//   GET  /owners                    POST /run/<what>: every step of the staff side (STEPS in board-meetings.ts) but opening an account; /run/room
//
// OFF unless BOARD_ACCOUNTS is "1". A board member has an ordinary app account; these pages answer only when that account's Contact is on
// an active seat the Secretary verified and opened (WCF_MemberBoard asks every time). Everyone else hears "not on the board" and nothing more.
//
// A vote and a signature are the signed-in person's own: the request never says whose, and Salesforce takes the seat from the Contact, which
// comes only from the session. The words above a signature come from here (CONSENT_WORDS), never from the browser. No Salesforce id leaves:
// records are sealed refs made for this member, and seats are "s1", "s2" and so on (conceal). The log gets the step only: never the motion,
// how someone voted, a note or a message.
//
// Whether someone runs the board is their seat's office, and Salesforce asks again at every step. They are still not staff: they get refs
// like everybody here, and never whose record a seat is or whose account is open.

import { Hono } from "hono";
import { BOARD_NO, CONSENT_VERSION, CONSENT_WORDS, MAX, PLANS, REPLIES, VOTES, type BoardHome, type BoardMe, type BoardPeople, type ItemFull, type MeetingFull } from "../src/lib/board-meetings";
import { agendaPdf, minutesPdf, pdfFile } from "./board-meeting-pdf";
import { STEPS as BOARD_STEPS, ZOOM_MS, chatCount, small, why } from "./board-meetings";
import { clean, conceal, makeRef, oneOf, readRef, reveal, rid, shapeChat, shapeHome, shapeItem, shapeMeeting, shapeMine, shapePeople, shapeWho, shapeYours, timeOf, whole, words, yes } from "./board-meetings-data";
import { sampleBoardAct, sampleBoardRead, sampleBoardSave, sampleMine, sampleOwners, sampleSeat } from "./board-meetings-sample";
import { boardAccountsOpen, boardWrittenOpen } from "./board-open";
import { callOpen, guestRoom, roomFor } from "./class-call";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, sfAnswer } from "./guard";
import { log, noInput, requireMember, wait } from "./member";
import { line, list } from "./member-events";
import { MemberServiceOff, mustBeFor, serviceFetch } from "./member-data";
import { withPhotoRefs } from "./photo-data";
import { slowDown, type MC } from "./member-store";
import { hostLink } from "./run-class";
import { SalesforceError } from "./salesforce";
import { saveKey } from "./save-key";
import type { Env, MemberVars } from "./types";

export const BOARD_BASE = "/services/apexrest/wcfmemberboard/v1";
type Raw = Record<string, unknown>;

/** Salesforce's own reason, which the page has words for. */
class Refused extends Error { constructor(public code: string) { super(code); } }

const mock = (c: MC) => useMock(c.env, c.req.url);
const me = (c: MC) => c.get("member").contactId;
async function said(res: Response, contactId: string): Promise<Raw> {
  if (res.ok) return mustBeFor(await res.json(), contactId);
  const why = ((await res.json().catch(() => null)) as Raw | null)?.error;
  if (typeof why === "string" && Object.hasOwn(BOARD_NO, why)) throw new Refused(why);
  throw new SalesforceError(res.status === 404 ? "not_found" : res.status === 403 ? "forbidden" : res.status === 400 ? "bad_request" : "upstream", `member board ${res.status}`);
}
/** One read for this member. what: Salesforce's own name for it. */
async function ask(c: MC, what: "home" | "meeting" | "item" | "chat" | "people" | "yours" | "owners", q: { id?: string; n?: number; item?: string; meeting?: string } = {}): Promise<Raw> {
  if (mock(c)) {
    const seat = sampleSeat(me(c));
    if (!seat) throw new Refused("not_on_board");
    return what === "owners" ? sampleOwners(seat) : sampleBoardRead(what, seat, q);
  }
  const query: Record<string, string> = { contact: me(c) };
  for (const [k, v] of Object.entries(q)) if (v !== undefined) query[k] = String(v);
  return said(await serviceFetch(c.env, `/${what}`, { base: BOARD_BASE, query }), me(c));
}
async function act(c: MC, what: string, body: Raw): Promise<void> {
  if (mock(c)) {
    const seat = sampleSeat(me(c));
    if (!seat) throw new Refused("not_on_board");
    try { sampleBoardAct(what, seat, body); } catch (e) { throw e instanceof SalesforceError && e.apexCode && Object.hasOwn(BOARD_NO, e.apexCode) ? new Refused(e.apexCode) : e; }
    return;
  }
  await said(await serviceFetch(c.env, `/${what}`, { base: BOARD_BASE, body: { contact: me(c), ...body } }), me(c));
}
function trouble(c: MC, what: string, e: unknown) {
  if (e instanceof MemberServiceOff) return c.json({ error: "not_connected" }, 503);
  if (e instanceof Refused) return c.json({ error: e.code }, e.code === "not_on_board" ? 403 : 409);
  if (e instanceof SalesforceError && e.code === "not_found") return c.json({ error: "not_found" }, 404);
  if (e instanceof SalesforceError && e.code === "forbidden") return c.json({ error: "forbidden" }, 403);
  console.error(`member_board_${what}_failed`, sfAnswer(e).error);
  return c.json({ error: "salesforce_unavailable" }, 502);
}
async function get(c: MC, what: string, go: () => Promise<Response>): Promise<Response> {
  try { return await go(); } catch (e) { return trouble(c, what, e); }
}
/** With written consents switched off, nobody is shown one or told to sign one. */
const written = (c: MC) => boardWrittenOpen(c.env, c.req.url);

export const memberBoard = new Hono<{ Bindings: Env; Variables: MemberVars }>();
memberBoard.use("*", requireMember, noInput, async (c, next) => (boardAccountsOpen(c.env, c.req.url) ? next() : c.json({ error: "not_found" }, 404)));

memberBoard.get("/me", (c) => get(c, "me", async () => {
  let raw: Raw;
  if (mock(c)) { const seat = sampleSeat(me(c)); raw = { onBoard: !!seat, mine: seat ? sampleMine(seat) : [] }; }
  else raw = await said(await serviceFetch(c.env, "/me", { base: BOARD_BASE, query: { contact: me(c) } }), me(c));
  const on = raw.onBoard === true, mine = on ? shapeMine(raw.mine).filter((m) => m.kind !== "sign" || written(c)) : [];
  return c.json(await conceal(c.env, me(c), { onBoard: on, mine } satisfies BoardMe));
}));
memberBoard.get("/", (c) => get(c, "home", async () => {
  const h: BoardHome = shapeHome(await ask(c, "home"), { written: written(c), accounts: true });
  if (!h.writtenOpen) { h.written = []; h.mine = h.mine.filter((m) => m.kind !== "sign"); }
  if (h.me) [h.me] = await withPhotoRefs(c.env, me(c), [h.me]);
  return c.json(await conceal(c.env, me(c), h));
}));
/** Everyone on the board, for the board. Each photo is a ref that opens for this member alone, and Salesforce asks again who may see it (WCF_MemberApi.canSee). */
memberBoard.get("/people", (c) => get(c, "people", async () => {
  const raw = await ask(c, "people");
  return c.json(await conceal(c.env, me(c), { roles: shapeWho(raw.roles), people: await withPhotoRefs(c.env, me(c), shapePeople(raw)) } satisfies BoardPeople));
}));
/** This member's own record. */
memberBoard.get("/yours", (c) => get(c, "yours", async () => {
  const y = shapeYours(await ask(c, "yours"));
  if (!written(c)) y.votes = y.votes.filter((v) => v.way !== "Written");
  return c.json(await conceal(c.env, me(c), y));
}));
/** The record this member's ref stands for, or an answer that says the page is too old. */
async function named(c: MC, ref: unknown): Promise<string> {
  const id = await readRef(c.env, me(c), ref);
  if (!id) throw new Refused("changed");
  return id;
}
const oneMeeting = async (c: MC, id: string): Promise<MeetingFull> => shapeMeeting(await ask(c, "meeting", { id }), id, callOpen(c.env));
memberBoard.get("/meeting/:ref", (c) => get(c, "meeting", async () => c.json(await conceal(c.env, me(c), await oneMeeting(c, await named(c, c.req.param("ref")))))));
for (const what of ["agenda", "minutes"] as const) {
  memberBoard.get(`/meeting/:ref/${what}.pdf`, (c) => get(c, `${what}_pdf`, async () => {
    const m = await oneMeeting(c, await named(c, c.req.param("ref")));
    // Minutes nobody has sent out yet are the draft of whoever keeps them.
    if (what === "minutes" && m.minutesStatus === "Draft" && !m.roles.secretary && !m.roles.chair) throw new Refused("minutes_not_out");
    return pdfFile(what === "agenda" ? agendaPdf(m) : minutesPdf(m), `WCF-board-${what}-${m.ref}.pdf`);
  }));
}
memberBoard.get("/item/:ref", (c) => get(c, "item", async () => {
  const id = await named(c, c.req.param("ref")), i: ItemFull = shapeItem(await ask(c, "item", { id }), id);
  if (!written(c)) i.motions = i.motions.filter((x) => x.way !== "Written");
  return c.json(await conceal(c.env, me(c), i));
}));
const chatOf = async (c: MC, q: { n: number; item?: string; meeting?: string }) => c.json(await conceal(c.env, me(c), shapeChat(await ask(c, "chat", q))));
memberBoard.get("/chat/:n", (c) => get(c, "chat", async () => { const n = chatCount(c.req.param("n")); return n ? chatOf(c, { n }) : c.json({ error: "bad_request" }, 400); }));
memberBoard.get("/meeting/:ref/chat", (c) => get(c, "chat", async () => chatOf(c, { n: 60, meeting: await named(c, c.req.param("ref")) })));
memberBoard.get("/item/:ref/chat", (c) => get(c, "chat", async () => chatOf(c, { n: 60, item: await named(c, c.req.param("ref")) })));

// ── what they do ─────────────────────────────────────────────────────────────

const REF = { ref: words(600) };
type Specs = Parameters<typeof clean>[1];
/** What each step takes, and what the log says about it. */
const STEPS: Record<string, { must: Specs; may?: Specs; log: (b: Raw) => string }> = {
  plan: { must: { ...REF, plan: oneOf(PLANS) }, log: () => "said whether they are coming" },
  here: { must: REF, log: () => "said they are here" },
  vote: { must: { ...REF, vote: oneOf(VOTES) }, log: () => "answered a vote" },
  sign: { must: { ...REF, version: oneOf([CONSENT_VERSION]), yes, name: words(MAX.signature) }, log: (b) => `${b.yes ? "signed" : "declined"} a written consent` },
  reply: { must: { ...REF, version: whole(1, 9999), answer: oneOf(REPLIES), note: words(MAX.correction, true) }, log: () => "answered the minutes" },
  done: { must: { ...REF, done: yes, answer: words(MAX.says, true) }, log: (b) => (b.done ? "finished a task" : "opened a task again") },
  bio: { must: { bio: words(MAX.bio, true) }, log: () => "changed their bio" },
  say: { must: { text: words(MAX.says, true) }, may: { item: words(600), meeting: words(600) }, log: () => "wrote in the board chat" },
  seen: { must: { at: timeOf }, log: () => "" },
};
/** The meeting's Zoom inside the page, as someone who isn't its host. Asked for as it opens; nothing is kept. */
memberBoard.post("/room", requireAppWrite, (c) => get(c, "room", async () => {
  if (!callOpen(c.env)) throw new Refused("call_off");
  const b = clean(await jsonObject(c), REF);
  if (!b) return c.json({ error: "bad_request" }, 400);
  const w = await slowDown(c.env, "member-board-room", c.get("member").memberId, { free: 20, capS: 600 });
  if (w) return wait(c, w);
  const m = await oneMeeting(c, await named(c, b.ref)), mine = m.seats.find((s) => s.id === m.roles.seatId);
  const room = m.zoomLink && mine ? await guestRoom(c.env, m.zoomLink, { name: mine.name, email: "" }, m.zoomPass ?? "") : null;
  if (!room) throw new Refused("no_meeting");
  return c.json(room);
}));
memberBoard.post("/:what", requireAppWrite, (c) => get(c, "save", async () => {
  const what = c.req.param("what");
  if (!Object.hasOwn(STEPS, what)) return c.json({ error: "not_found" }, 404);
  const step = STEPS[what], sent = await jsonObject(c), b = clean(sent, step.must, step.may), key = saveKey(c);
  if (!b) {
    // The words above the signature changed since the page opened: nothing is signed that wasn't read.
    if (what === "sign" && sent && sent.version !== CONSENT_VERSION) throw new Refused("changed");
    return c.json({ error: Object.values(sent ?? {}).some((v) => typeof v === "string" && v.length > 1000) ? "too_long" : "bad_details" }, 400);
  }
  if (what === "sign" && !written(c)) throw new Refused("consent_off");
  if (what === "sign" && b.yes && !b.name) return c.json({ error: "bad_details" }, 400);
  if (what === "say" && (!key || !b.text || (b.item && b.meeting))) return c.json({ error: "bad_details" }, 400);
  const w = await slowDown(c.env, "member-board", c.get("member").memberId, { free: 120, capS: 600, quietS: 3600 });
  if (w) return wait(c, w);
  const { ref, version, item, meeting, ...rest } = b, body: Raw = { ...rest };
  if ("ref" in b) body.id = await named(c, ref);
  if (what === "reply") body.version = version;
  if (what === "sign") body.words = b.yes ? `${CONSENT_VERSION}: ${CONSENT_WORDS}` : null;
  if (what === "say") Object.assign(body, { itemId: item ? await named(c, item) : null, meetingId: meeting ? await named(c, meeting) : null, saveKey: key });
  try {
    await act(c, what, body);
  } catch (e) {
    if (what !== "seen") await log(c, "member.board", me(c), e instanceof Refused ? "denied" : "error", `${step.log(b)}: ${e instanceof Refused ? e.code : "not saved"}`);
    throw e;
  }
  if (what !== "seen") await log(c, "member.board", me(c), "ok", step.log(b));
  return c.json({ ok: true });
}));

// ── running the board, for the Chair and the Secretary ───────────────────────

/** Whose account opens is for staff, and the chat has its own way in above. */
const NOT_HERE = ["account", "say"];
/** One step, and its line in the log: what was done and to which record, never what was in it. */
async function run(c: MC, what: string, body: Raw, detail?: string): Promise<Raw> {
  const said_ = (record: string | null, more?: string) => [`ran the board: ${what}`, detail, record, more].filter(Boolean).join(", ");
  try {
    let got: Raw;
    if (mock(c)) {
      const seat = sampleSeat(me(c));
      if (!seat) throw new Refused("not_on_board");
      try { got = sampleBoardSave(what, body, seat); } catch (e) { throw e instanceof SalesforceError && e.apexCode && Object.hasOwn(BOARD_NO, e.apexCode) ? new Refused(e.apexCode) : e; }
    } else got = await said(await serviceFetch(c.env, `/run/${what}`, { base: BOARD_BASE, body: { contact: me(c), ...body }, ...(what === "zoom" || what === "host" ? { timeoutMs: ZOOM_MS } : {}) }), me(c));
    await log(c, "member.board", me(c), "ok", said_(rid(got.id) ?? rid(body.id)));
    return got;
  } catch (e) {
    await log(c, "member.board", me(c), e instanceof Refused || (e instanceof SalesforceError && e.code === "forbidden") ? "denied" : "error", said_(rid(body.id), e instanceof Refused ? e.code : "not saved"));
    throw e;
  }
}
/** What they sent, with its refs read and every box checked as on the staff side; or the answer that says why not. */
async function sentStep(c: MC, what: string): Promise<Raw | Response> {
  const sent = await jsonObject(c), b = sent && await reveal(c.env, me(c), sent), step = BOARD_STEPS[what];
  if (sent && !b) throw new Refused("changed");
  const ok = clean(b, step.must, step.may);
  if (!ok) return c.json({ error: why(b) }, 400);
  const w = await slowDown(c.env, "member-board-run", c.get("member").memberId, { free: 600, capS: 300, quietS: 3600 });
  return w ? wait(c, w) : ok;
}
memberBoard.get("/owners", (c) => get(c, "owners", async () => {
  const raw = await ask(c, "owners");
  return c.json(await conceal(c.env, me(c), { owners: list(raw.owners).slice(0, 500).flatMap((o) => { const id = rid(o.id), name = line(o.name, 121); return id && name ? [{ id, name }] : []; }) }));
}));
/** The meeting's Zoom inside the page, as its host. The key goes to this browser for this call only. */
memberBoard.post("/run/room", requireAppWrite, (c) => get(c, "run", async () => {
  if (!callOpen(c.env)) throw new Refused("call_off");
  const b = await sentStep(c, "host");
  if (b instanceof Response) return b;
  const got = await run(c, "host", b, "in the app"), url = hostLink(got.url), pass = typeof got.pass === "string" && /^[\x21-\x7e]{1,64}$/.test(got.pass) ? got.pass : "";
  const m = await oneMeeting(c, String(b.id)), name = m.seats.find((s) => s.id === m.roles.seatId)?.name ?? "Warriors Choice Foundation";
  const room = url && await roomFor(c.env, url, "host", { name, email: "" }, pass);
  if (!room) throw new SalesforceError("upstream", "no host link");
  return c.json(room);
}));
memberBoard.post("/run/:what", requireAppWrite, (c) => get(c, "run", async () => {
  const what = c.req.param("what");
  if (!Object.hasOwn(BOARD_STEPS, what) || NOT_HERE.includes(what)) return c.json({ error: "not_found" }, 404);
  const b = await sentStep(c, what), step = BOARD_STEPS[what], key = saveKey(c);
  if (b instanceof Response) return b;
  if (step.key && !b.id && !key) return c.json({ error: "bad_request" }, 400);
  if (what === "motion" && b.way === "Written" && !written(c)) throw new Refused("consent_off");
  // One already written stays closed to signatures while the switch is off.
  if (what === "open" && !written(c) && shapeHome(await ask(c, "home"), { written: false, accounts: true }).written.some((x) => x.id.slice(0, 15) === String(b.id).slice(0, 15))) throw new Refused("consent_off");
  const got = await run(c, what, step.key ? { ...b, saveKey: key } : b, small(what, b));
  if (what === "host") {
    const url = hostLink(got.url);
    if (!url) throw new SalesforceError("upstream", "no host link");
    return c.json({ url });
  }
  const id = rid(got.id);
  return c.json({ id: id && await makeRef(c.env, me(c), id) });
}));
