// A made-up board for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with (WCF_BoardMeetings). The board
// belongs to a walking club that doesn't exist: every name, meeting, motion and message is invented. The main rules behave as Salesforce's
// do, closely enough to run a meeting from the first draft of its agenda to filed minutes with several people signed in.

import { newAgenda, type AgendaPart } from "../src/lib/board-meetings";
import { mockStaff } from "./mock";
import { SalesforceError } from "./salesforce";
import { todayEt } from "./time";

type Raw = Record<string, unknown>;
interface SeatRow { id: string; name: string; title: string | null; bio: string | null; termEnd: string | null; office: string | null; type: string; voting: boolean; active: boolean; verified: boolean; open: boolean; personId: string | null; person: string | null; seenAt: string | null }
interface MeetingRow extends Raw { id: string; ref: string; title: string; kind: string; status: string; startsAt: string | null; minutes: number | null; agenda: AgendaPart[]; minutesStatus: string; minutesVersion: number; seen: string; zoomId: string | null }
interface MotionRow extends Raw { id: string; ref: string; way: string; meetingId: string | null; itemId: string | null; minutesOfId: string | null; wording: string; movedById: string | null; secondedById: string | null; state: string; setNeeded: number | null; votes: { seatId: string; vote: string; bySecretary: boolean; at: string; signature: string | null }[]; for: number; needed: number; result: string | null; recordUrl: string | null; minutesVersion: number }
interface ItemRow extends Raw { id: string; code: string | null; topic: string; lane: string; wording: string | null; revision: number; meetingId: string | null; disposition: string | null; cycleStatus: string | null }
interface TaskRow { id: string; ref: string; kind: string; itemId: string | null; meetingId: string | null; what: string | null; seatId: string | null; person: string | null; dueOn: string | null; doneOn: string | null; answer: string | null }
interface Place { meetingId: string; seatId: string; plan: string | null; hereAt: string | null; state: string | null; how: string | null }

const MIN = 60_000, DAY = 86_400_000;
/** Whose sample accounts are on the board: GET /api/member/sample/board/1 to 4. */
export const SAMPLE_BOARD = ["003SAMPLE0000029", "003SAMPLE0000039", "003SAMPLE0000049", "003SAMPLE0000059"];
let seats: SeatRow[] = [], meetings: MeetingRow[] = [], motions: MotionRow[] = [], items: ItemRow[] = [], tasks: TaskRow[] = [], places: Place[] = [], replies: Raw[] = [], chat: Raw[] = [];
let seq = 0, tick = 0, made = false;
const keys = new Map<string, string>();
const id = () => `a0XSAMPLE${String(8800000 + ++seq)}`;
const at = (days: number, minutes = 0) => new Date(Date.now() + days * DAY + minutes * MIN).toISOString();
const ymd = (days: number) => todayEt(Date.parse(at(days)));
/** Never the same twice, as Salesforce's own stamp of a change. */
const stamp = () => new Date(Date.now() + ++tick).toISOString();
const no = (status: 400 | 403 | 404 | 409, code: string) => new SalesforceError(status === 403 ? "forbidden" : status === 404 ? "not_found" : "bad_request", `sample ${status}`, code);

export function resetBoardMeetings(): void {
  made = true;
  seq = 0;
  keys.clear();
  motions = []; tasks = []; places = []; replies = []; chat = [];
  const seat = (name: string, office: string | null, k: number, more: Partial<SeatRow> = {}): SeatRow => ({ id: id(), name, title: null, bio: null, termEnd: null, office, type: "Director", voting: true, active: true, verified: true, open: true, personId: SAMPLE_BOARD[k] ?? null, person: SAMPLE_BOARD[k] ? name : null, seenAt: null, ...more });
  seats = [
    seat("Sample Director One", "Chair", 0, { title: "President & Founder", termEnd: ymd(400), bio: "Started the walking club with four friends and one map. Leads the Saturday hill walk and still gets lost about once a year.\n\nBefore the club, Sample ran a small bakery. (Sample text.)" }),
    seat("Sample Director Two", "Treasurer", 1, { title: "Treasurer", termEnd: ymd(220), bio: "Keeps the club\u2019s accounts and the box of spare laces. Joined as a volunteer on the spring walk. (Sample text.)" }),
    seat("Sample Director Three", "Secretary", 2, { bio: "Writes down who walked where, and brings the tea. (Sample text.)" }),
    seat("Sample Trustee", null, 3, { type: "Non-voting trustee", voting: false })];
  const [one, two, three, trustee] = seats;
  const meeting = (title: string, status: string, startsAt: string | null, more: Raw = {}): MeetingRow => ({
    id: id(), ref: `BM-${String(1000 + seq)}`, title, kind: "Quarterly", status, startsAt, minutes: 60, place: "Zoom", presidingId: one.id, recorder: "Sample Secretary", zoomId: null, zoomLink: null, zoomPass: null, zoomAt: null, zoomAsked: false,
    noticeOn: null, noticeHow: null, noticeRecord: null, inOffice: null, quorumNeeded: null, quorumBasis: null, openedAt: null, adjournedAt: null, guests: null, agenda: newAgenda(), nextAt: null,
    minutesStatus: "Draft", minutesVersion: 0, minutesBy: null, minutesSentOn: null, minutesApprovedOn: null, minutesBasis: null, minutesRecord: null, seen: stamp(), ...more,
  } as MeetingRow);
  const notes = (said: Record<string, string>): AgendaPart[] => newAgenda().map((p) => ({ ...p, notes: said[p.key] ?? null }));
  const past = meeting("Autumn meeting (sample)", "Ended", at(-90), { inOffice: 3, openedAt: at(-90), adjournedAt: at(-90, 52), minutesStatus: "Filed", minutesVersion: 1, minutesBy: "Sample Secretary", minutesSentOn: at(-85), minutesApprovedOn: ymd(-60), minutesBasis: "Motion of the board, carried (sample)", minutesRecord: "https://example.org/sample-minutes",
    noticeOn: ymd(-100), noticeHow: "Email from the Secretary (sample)", agenda: notes({ call: "Agenda adopted as sent. No conflicts named. (Sample.)", old: "The trail map was finished. (Sample.)" }) });
  const last = meeting("Winter planning call (sample)", "Ended", at(-6), { kind: "Special", inOffice: 3, openedAt: at(-6), adjournedAt: at(-6, 41), minutesStatus: "With the board", minutesVersion: 1, minutesBy: "Sample Secretary", minutesSentOn: at(-4),
    noticeOn: ymd(-14), noticeHow: "Email from the Secretary (sample)", guests: "Sample Guest, trail volunteer", agenda: notes({ call: "Agenda adopted as sent. No conflicts named. (Sample.)", new: "The club talked about a second walking route. (Sample.)", adjourn: "Adjourned with thanks. (Sample.)" }) });
  const next = meeting("First quarter meeting (sample)", "Planned", at(0, 45), { zoomId: "81234567890", zoomLink: "https://zoom.us/j/81234567890?pwd=sample", zoomPass: "246810", noticeOn: ymd(-8), noticeHow: "Email from the Secretary (sample)", nextAt: at(90) });
  next.zoomAt = next.startsAt;
  meetings = [next, last, past, meeting("Annual meeting (sample)", "Planning", at(120), { kind: "Annual", minutes: 90, agenda: [] })];
  const item = (topic: string, more: Partial<ItemRow> = {}): ItemRow => ({ id: id(), code: null, topic, section: "New business", lane: "Decision", neededBy: null, meetingId: null, cycleId: null, cycle: null, cycleStatus: null, disposition: null, decidedOn: null, recordUrl: null,
    sponsor: null, requestedOutcome: null, recommendation: null, alternatives: null, impact: null, evidenceUrl: null, wording: null, revision: 0, createdAt: at(-10), ...more });
  items = [
    item("Buy a second trail map board (sample)", { meetingId: next.id, sponsor: "Trail group (sample)", requestedOutcome: "Permission to buy one board.", recommendation: "Buy the wooden one. (Sample.)", impact: "One weekend of work for four people. (Sample.)", wording: "RESOLVED, that the walking club buys a second trail map board. (Sample text.)", revision: 1 }),
    item("Name for the spring walk (sample)", { lane: "Discussion", neededBy: ymd(30) }),
    item("Adopt the lost dog plan (sample)", { neededBy: ymd(20), wording: "RESOLVED, that the walking club adopts the lost dog plan as presented. (Sample text.)", revision: 1 }),
    item("Adopt the hiking boots policy (sample)", { disposition: "Approved", decidedOn: ymd(-58), recordUrl: "https://example.org/sample-minutes", wording: "RESOLVED, that members wear boots on wet days. (Sample text.)", revision: 1, createdAt: at(-110) }),
  ];
  for (const s of [one, two]) for (const m of [past, last]) places.push({ meetingId: m.id, seatId: s.id, plan: "Coming", hereAt: m.startsAt, state: "Present", how: "Zoom" });
  places.push({ meetingId: last.id, seatId: three.id, plan: "Not coming", hereAt: null, state: "Absent", how: null }, { meetingId: past.id, seatId: three.id, plan: "Coming", hereAt: null, state: "Present", how: "In person" }, { meetingId: next.id, seatId: two.id, plan: "Coming", hereAt: null, state: null, how: null });
  motions.push({ ...blank("Meeting"), meetingId: past.id, itemId: items[3].id, itemRevision: 1, wording: items[3].wording!, movedById: two.id, secondedById: three.id, state: "Closed", openedAt: at(-90, 30), closedAt: at(-90, 32), inOffice: 3, present: 3, needed: 2, for: 2, against: 0, abstained: 1, recused: 0, result: "Carried",
    votes: [one, two, three].map((s, k) => ({ seatId: s.id, vote: k === 0 ? "Abstain" : "For", bySecretary: k === 2, at: at(-90, 31), signature: null })) });
  motions.push({ ...blank("Written"), itemId: items[2].id, itemRevision: 1, wording: items[2].wording!, state: "Open", openedAt: at(-2), dueOn: ymd(5), inOffice: 3, needed: 3, votes: [{ seatId: two.id, vote: "Signed", bySecretary: false, at: at(-1), signature: "Sample Director Two" }] });
  tasks = [
    task({ kind: "Review", itemId: items[0].id, seatId: one.id, dueOn: ymd(2) }), task({ kind: "Review", itemId: items[0].id, seatId: trustee.id, dueOn: ymd(2), doneOn: ymd(-1), answer: "Looks good. Ask about the delivery cost. (Sample.)" }),
    task({ kind: "Action", meetingId: last.id, what: "Walk the second route and time it (sample)", seatId: two.id, dueOn: ymd(9) }), task({ kind: "Action", meetingId: last.id, what: "Print the new route cards (sample)", person: "Sample Coordinator", dueOn: ymd(-1) }),
  ];
  replies = [{ id: id(), meetingId: last.id, seatId: two.id, version: 1, answer: "Correction", note: "The call ended at 41 minutes, not 45. (Sample.)", settled: false, at: at(-3) }];
  const said = (seatId: string | null, role: string | null, text: string, days: number, itemId: string | null = null) => chat.push({ id: id(), text, seatId, role, itemId, meetingId: null, at: at(days) });
  said(null, "Secretary", "Welcome. This is where the board talks between meetings. (Sample.)", -9);
  said(two.id, null, "Does the wooden board need a stand, or does it hang? (Sample.)", -2, items[0].id);
  said(trustee.id, null, "It hangs. I measured the wall. (Sample.)", -1.5, items[0].id);
}
const task = (more: Partial<TaskRow>): TaskRow => ({ id: id(), ref: `BT-${1000 + seq}`, kind: "Action", itemId: null, meetingId: null, what: null, seatId: null, person: null, dueOn: null, doneOn: null, answer: null, ...more });
const blank = (way: string): MotionRow => ({ id: id(), ref: `M-${1000 + seq}`, way, meetingId: null, itemId: null, itemRevision: null, minutesOfId: null, minutesVersion: 0, wording: "", movedById: null, secondedById: null, state: "Draft", setNeeded: null, neededWhy: null, dueOn: null, openedAt: null, closedAt: null,
  inOffice: 0, present: 0, needed: 0, for: 0, against: 0, abstained: 0, recused: 0, result: null, recordUrl: null, votes: [] });
const start = () => { if (!made) resetBoardMeetings(); };

// ── who is asking: null = the staff login, which holds every role in sample data ──
type Me = SeatRow | null;
export function sampleSeat(contactId: string): SeatRow | null {
  start();
  return seats.find((s) => s.personId === contactId && s.active && s.verified && s.open) ?? null;
}
/** The Chair and the Secretary run the board from their own pages too, each within their office (WCF_BoardMeetings.member). */
const secretary = (me: Me) => !me || me.office === "Secretary", sees = (me: Me) => secretary(me) || me?.office === "Chair";
const roles = (me: Me) => ({ secretary: secretary(me), chair: !me || me.office === "Chair", responder: !me, seatId: me?.id ?? null, votes: !!me?.voting });
const seatsFor = (me: Me) => seats.map(({ seenAt: _s, bio: _b, termEnd: _t, verified, open, personId, person, ...s }) => (me ? s : { ...s, verified, open, personId, person }));
const find = <T extends { id: string }>(all: T[], x: unknown): T => { const r = all.find((v) => v.id === x); if (!r) throw no(404, "not_found"); return r; };
const meetingOf = (x: unknown, me: Me): MeetingRow => { const m = find(meetings, x); if (!sees(me) && m.status === "Planning") throw no(404, "not_found"); return m; };
const head = (m: MeetingRow) => ({ id: m.id, ref: m.ref, title: m.title, kind: m.kind, status: m.status, startsAt: m.startsAt, minutes: m.minutes, place: m.place, zoom: !!m.zoomId, minutesStatus: m.minutesStatus, minutesVersion: m.minutesVersion });
const directors = () => seats.filter((s) => s.active && s.voting);
const majority = (k: number) => Math.floor(k / 2) + 1;
const present = (m: string) => places.filter((p) => p.meetingId === m && p.state === "Present" && seats.some((s) => s.id === p.seatId && s.voting)).map((p) => p.seatId);
const quorum = (m: MeetingRow) => (m.quorumNeeded as number | null) ?? majority((m.inOffice as number | null) ?? directors().length);
function motionFor(x: MotionRow, me: Me) {
  const { votes, minutesVersion: _v, ...rest } = x, mine = me && votes.find((v) => v.seatId === me.id);
  return { ...rest, minutesStatus: x.meetingId ? find(meetings, x.meetingId).minutesStatus : null, answered: votes.map((v) => v.seatId), mine: mine?.vote ?? null,
    votes: votes.filter((v) => x.state === "Closed" || x.way === "Written" || v.seatId === me?.id || (secretary(me) && v.bySecretary)) };
}
const taskFor = (t: TaskRow, me: Me) => ({ ...t, item: t.itemId ? find(items, t.itemId).topic : null, mine: !!me && t.seatId === me.id });
const lastMotion = (i: ItemRow) => [...motions].reverse().find((x) => x.itemId === i.id && x.state !== "Withdrawn");
function itemHead(i: ItemRow) {
  const x = lastMotion(i), asked = tasks.filter((t) => t.itemId === i.id);
  const { wording: _w, sponsor: _s, requestedOutcome: _r, recommendation: _c, alternatives: _a, impact: _i, evidenceUrl: _e, ...rest } = i;
  return { ...rest, asked: asked.map((t) => t.seatId), done: asked.filter((t) => t.doneOn).length,
    motion: x ? { id: x.id, way: x.way, state: x.state, result: x.result, closedAt: x.closedAt, meetingId: x.meetingId, minutesStatus: x.meetingId ? find(meetings, x.meetingId).minutesStatus : null, recorded: !!x.recordUrl } : null };
}
const shared = (i: ItemRow) => (!!i.meetingId && find(meetings, i.meetingId).status !== "Planning") || tasks.some((t) => t.itemId === i.id) || motions.some((x) => x.itemId === i.id && x.state !== "Draft") || !!i.disposition;
const itemOf = (x: unknown, me: Me): ItemRow => { const i = find(items, x); if (!sees(me) && !shared(i)) throw no(404, "not_found"); return i; };
const bySoon = (a: TaskRow, b: TaskRow) => Number(!!a.doneOn) - Number(!!b.doneOn) || (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999");

export function sampleMine(me: SeatRow): Raw[] {
  const out: Raw[] = [];
  for (const m of [...meetings].sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""))) {
    if (m.status === "In session") out.push({ kind: "now", id: m.id, title: m.title, due: null });
    else if (m.status === "Planned" && m.startsAt! > at(0) && !places.some((p) => p.meetingId === m.id && p.seatId === me.id && p.plan)) out.push({ kind: "plan", id: m.id, title: m.title, due: todayEt(Date.parse(m.startsAt!)) });
    else if (m.minutesStatus === "With the board" && !replies.some((r) => r.meetingId === m.id && r.seatId === me.id && r.version === m.minutesVersion)) out.push({ kind: "minutes", id: m.id, title: m.title, due: null });
  }
  if (me.voting) for (const x of motions) if (x.way === "Written" && x.state === "Open" && !x.votes.some((v) => v.seatId === me.id)) out.push({ kind: "sign", id: x.id, title: x.ref, due: x.dueOn });
  for (const t of [...tasks].sort(bySoon)) if (t.seatId === me.id && !t.doneOn) out.push(t.kind === "Review" ? { kind: "review", id: t.itemId, title: find(items, t.itemId).topic, due: t.dueOn } : { kind: "action", id: t.meetingId, title: t.what, due: t.dueOn });
  if (sees(me)) for (const w of sampleBoardMeetingsWaiting()) {
    const kind = ({ minutes: "write", corrections: "correct", file: "file", outcomes: "record" } as Record<string, string>)[String(w.what)];
    if (secretary(me) || kind === "write" || kind === "correct") out.push({ kind, id: w.id, title: w.title, due: null });
  }
  return out;
}
/** For Home and Everything waiting, as WCF_BoardMeetings.staffWaiting answers. */
export function sampleBoardMeetingsWaiting(): Raw[] {
  start();
  return meetings.filter((m) => m.status === "Ended" || m.zoomAsked).flatMap((m) => {
    if (m.status !== "Ended") return m.status === "Planning" || m.status === "Planned" ? [{ id: m.id, title: m.title, what: "zoom", n: null, since: ymd(0) }] : [];
    const fixes = replies.filter((r) => r.meetingId === m.id && r.answer === "Correction" && !r.settled).length, left = motions.filter((x) => x.meetingId === m.id && x.state === "Closed" && x.itemId && !find(items, x.itemId).disposition).length;
    const what = m.minutesStatus === "Draft" ? "minutes" : m.minutesStatus === "With the board" && fixes ? "corrections" : m.minutesStatus === "Approved" ? "file" : m.minutesStatus === "Filed" && left ? "outcomes" : null;
    return what ? [{ id: m.id, title: m.title, what, n: what === "corrections" ? fixes : what === "outcomes" ? left : null, since: String(what === "file" ? m.minutesApprovedOn : m.adjournedAt).slice(0, 10) }] : [];
  });
}

const personFor = (s: SeatRow, me: Me, bio: boolean): Raw => ({ id: s.id, name: s.name, title: s.title, office: s.office, type: s.type, voting: s.voting, termStart: null, termEnd: s.termEnd, photo: me && seats.indexOf(s) % 3 === 0 ? "069SAMPLE000100" : null, mine: s.id === me?.id, ...(bio ? { bio: s.bio } : {}) });

export function sampleBoardRead(what: "home" | "meeting" | "item" | "chat" | "people" | "yours", me: Me, q: { id?: string; n?: number; item?: string; meeting?: string } = {}): Raw {
  start();
  if (what === "home") {
    const seen = me?.seenAt ?? "2000";
    return {
      roles: roles(me), seats: seatsFor(me), meetings: meetings.filter((m) => sees(me) || m.status !== "Planning").sort((a, b) => (b.startsAt ?? "9999").localeCompare(a.startsAt ?? "9999")).map(head),
      written: motions.filter((x) => x.way === "Written" && (sees(me) || x.state !== "Draft")).map((x) => motionFor(x, me)), items: items.filter((i) => sees(me) || shared(i)).map(itemHead), tasks: [...tasks].sort(bySoon).map((t) => taskFor(t, me)),
      replied: me ? replies.filter((r) => r.seatId === me.id).map((r) => ({ meetingId: r.meetingId, version: r.version })) : [],
      chat: { total: chat.length, news: me ? chat.filter((m) => m.seatId !== me.id && String(m.at) > seen).length : 0, lastAt: chat.length ? chat[chat.length - 1].at : null }, ...(me ? { mine: sampleMine(me), me: personFor(me, me, false) } : {}),
    };
  }
  if (what === "people") return { roles: roles(me), people: seats.filter((s) => s.active).map((s) => personFor(s, me, true)) };
  if (what === "yours") {
    return {
      roles: roles(me),
      votes: [...motions].reverse().flatMap((x) => { const v = x.votes.find((o) => o.seatId === me?.id); return v ? [{ ...x, votes: undefined, vote: v.vote, bySecretary: v.bySecretary, at: v.at, meeting: x.meetingId ? find(meetings, x.meetingId).title : null, item: x.itemId ? find(items, x.itemId).topic : null }] : []; }),
      meetings: places.filter((p) => p.seatId === me?.id && find(meetings, p.meetingId).status === "Ended").map((p) => ({ id: p.meetingId, title: find(meetings, p.meetingId).title, startsAt: find(meetings, p.meetingId).startsAt, state: p.state, how: p.how }))
        .sort((a, b) => String(b.startsAt).localeCompare(String(a.startsAt))),
    };
  }
  if (what === "meeting") {
    const m = meetingOf(q.id, me), { zoomId, zoomAt, ...rest } = m, inOffice = (m.inOffice as number | null) ?? directors().length;
    return {
      ...rest, ...head(m), zoomOld: !!zoomId && zoomAt !== m.startsAt, inOffice, quorumNeeded: quorum(m), quorumSet: m.quorumNeeded !== null, agenda: m.agenda.map((p) => (!sees(me) && m.minutesStatus === "Draft" ? { ...p, notes: null } : p)),
      attendance: places.filter((p) => p.meetingId === m.id), motions: motions.filter((x) => x.meetingId === m.id).map((x) => motionFor(x, me)), replies: replies.filter((r) => r.meetingId === m.id && (sees(me) || r.seatId === me?.id)),
      tasks: tasks.filter((t) => t.meetingId === m.id).sort(bySoon).map((t) => taskFor(t, me)), items: items.filter((i) => i.meetingId === m.id).map(itemHead), seats: seatsFor(me), roles: roles(me),
    };
  }
  if (what === "item") {
    const i = itemOf(q.id, me);
    return { ...i, ...itemHead(i), tasks: tasks.filter((t) => t.itemId === i.id).sort(bySoon).map((t) => taskFor(t, me)), motions: motions.filter((x) => x.itemId === i.id && (sees(me) || x.state !== "Draft")).map((x) => motionFor(x, me)),
      meetings: meetings.filter((m) => sees(me) || m.status !== "Planning").map(head), seats: seatsFor(me), roles: roles(me) };
  }
  if (q.item) itemOf(q.item, me);
  if (q.meeting) meetingOf(q.meeting, me);
  const all = chat.filter((m) => (!q.item || m.itemId === q.item) && (!q.meeting || m.meetingId === q.meeting));
  return { messages: all.slice(-(q.n ?? 60)).map((m) => ({ ...m, item: m.itemId ? find(items, m.itemId).topic : null, meeting: m.meetingId ? find(meetings, m.meetingId).title : null, mine: !!me && m.seatId === me.id })), total: all.length, seats: seatsFor(me), roles: roles(me) };
}

const once = (key: unknown, make: () => string): string => {
  const had = typeof key === "string" ? keys.get(key) : undefined;
  if (had) return had;
  const got = make();
  if (typeof key === "string") keys.set(key, got);
  return got;
};
const unlocked = (m: MeetingRow) => {
  if (m.minutesStatus === "Approved" || m.minutesStatus === "Filed") throw no(409, "minutes_locked");
  if (motions.some((x) => x.minutesOfId === m.id && x.state === "Open")) throw no(409, "minutes_being_voted");
};
const place = (meetingId: string, seatId: string): Place => {
  let p = places.find((x) => x.meetingId === meetingId && x.seatId === seatId);
  if (!p) places.push(p = { meetingId, seatId, plan: null, hereAt: null, state: null, how: null });
  return p;
};
function cast(x: MotionRow, seatId: string, vote: string, bySecretary: boolean, signature: string | null = null) {
  x.votes = [...x.votes.filter((v) => v.seatId !== seatId), { seatId, vote, bySecretary, at: at(0), signature }];
}
function finish(x: MotionRow) {
  const wrote = x.way === "Written", k = (v: string) => x.votes.filter((y) => y.vote === v).length, office = directors().length;
  Object.assign(x, { for: wrote ? k("Signed") : k("For"), against: wrote ? k("Declined") : k("Against"), abstained: k("Abstain"), recused: k("Recused"), needed: wrote ? office : x.setNeeded ?? majority(x.present as number), state: "Closed", closedAt: at(0), ...(wrote ? { inOffice: office } : {}) });
  x.result = x.for >= x.needed ? "Carried" : "Not carried";
  if (!x.minutesOfId || x.result !== "Carried") return;
  const m = find(meetings, x.minutesOfId);
  if (m.minutesStatus !== "With the board" || m.minutesVersion !== x.minutesVersion) throw no(409, "minutes_changed");
  Object.assign(m, { minutesStatus: "Approved", minutesApprovedOn: ymd(0), minutesBasis: `${wrote ? "Written consent" : "Motion"} ${x.ref}, carried`, seen: stamp() });
}
const MEETING_BOXES = ["title", "kind", "startsAt", "minutes", "place", "presidingId", "recorder", "noticeOn", "noticeHow", "noticeRecord", "guests", "nextAt", "minutesBy", "quorumNeeded", "quorumBasis", "agenda"];

const SECRETARYS = ["vote", "approved", "file", "consent", "outcome"];
/** One step by whoever runs the board: staff, or the Chair or the Secretary on their own pages (me). */
export function sampleBoardSave(what: string, b: Raw, me: Me = null): Raw {
  start();
  if (me) {
    if (!sees(me) || (!secretary(me) && (SECRETARYS.includes(what) || (what === "item" && b.id)))) throw no(403, "forbidden");
    if (what === "account" || what === "say") throw no(404, "not_found");
    if (what === "vote" && b.seatId === me.id) throw no(409, "own_vote");
  }
  if (what === "say") return { id: once(b.saveKey, () => { const m = { id: id(), text: b.text, seatId: null, role: "Secretary", itemId: b.itemId ?? null, meetingId: b.meetingId ?? null, at: at(0) }; chat.push(m); return m.id; }) };
  if (what === "meeting") {
    const boxes = Object.fromEntries(MEETING_BOXES.filter((k) => k in b).map((k) => [k, b[k]]));
    if (b.id) {
      const m = find(meetings, b.id);
      if (b.seen !== m.seen) throw no(409, "changed");
      if (m.status === "Cancelled") throw no(409, "meeting_cancelled");
      unlocked(m);
      if ("startsAt" in b && m.openedAt && b.startsAt !== m.startsAt) throw no(409, "already_started");
      if (b.quorumNeeded && !b.quorumBasis) throw no(400, "quorum_basis_required");
      Object.assign(m, boxes, { seen: stamp() });
      if (m.status !== "Planning" && !m.startsAt) throw no(400, "time_required");
      return { id: m.id };
    }
    return { id: once(b.saveKey, () => {
      const m = { ...meetings[meetings.length - 1], id: id(), ref: `BM-${1000 + seq}`, title: "", kind: "Quarterly", status: "Planning", startsAt: null, minutes: 60, place: null, presidingId: null, recorder: null, zoomId: null, zoomLink: null, zoomPass: null, zoomAt: null, zoomAsked: false, noticeOn: null, noticeHow: null,
        noticeRecord: null, inOffice: null, quorumNeeded: null, quorumBasis: null, openedAt: null, adjournedAt: null, guests: null, agenda: [], nextAt: null, minutesStatus: "Draft", minutesVersion: 0, minutesBy: null, minutesSentOn: null, minutesApprovedOn: null, minutesBasis: null, minutesRecord: null, ...boxes, seen: stamp() } as MeetingRow;
      meetings.push(m);
      return m.id;
    }) };
  }
  if (what === "status") {
    const m = find(meetings, b.id), to = String(b.to), was = m.status;
    if (to === was) return { id: m.id };
    if (to === "Planned" && was === "Planning") { if (!m.startsAt) throw no(400, "time_required"); }
    else if (to === "Planning" && was === "Planned") { /* taken back */ }
    else if (to === "Cancelled" && (was === "Planned" || was === "Planning")) for (const i of items) { if (i.meetingId === m.id) i.meetingId = null; }
    else if (to === "In session" && was === "Planned") {
      if (Math.abs(Date.parse(m.startsAt!) - Date.now()) > 24 * 3_600_000) throw no(409, "not_the_day");
      Object.assign(m, { openedAt: at(0), inOffice: directors().length });
    } else if (to === "In session" && was === "Ended") {
      if (m.minutesStatus !== "Draft" || m.minutesVersion || Date.parse(String(m.adjournedAt)) < Date.now() - 3 * 3_600_000) throw no(409, "stays_ended");
      m.adjournedAt = null;
    } else if (to === "Ended" && was === "In session") {
      if (motions.some((x) => x.meetingId === m.id && x.state === "Open")) throw no(409, "vote_open");
      m.adjournedAt = at(0);
    } else throw no(409, "bad_change");
    Object.assign(m, { status: to, seen: stamp() });
    return { id: m.id };
  }
  if (what === "attend") {
    const m = find(meetings, b.id);
    if (m.status !== "In session" && m.status !== "Ended") throw no(409, "not_in_session");
    unlocked(m);
    Object.assign(place(m.id, find(seats, b.seatId).id), { state: b.state, how: b.state === "Present" ? b.how ?? null : null });
    return { id: m.id };
  }
  if (what === "zoom") {
    const m = find(meetings, b.id);
    if (!m.startsAt) throw no(400, "time_required");
    // From a board member's own page it asks staff, as in Salesforce.
    if (me) {
      if (m.zoomId && m.zoomAt === m.startsAt) throw no(409, "bad_change");
      m.zoomAsked = true;
      return { id: m.id };
    }
    m.zoomAsked = false;
    Object.assign(m, m.zoomId ? { zoomAt: m.startsAt } : { zoomId: "81234567891", zoomLink: "https://zoom.us/j/81234567891?pwd=sample", zoomPass: "135790", zoomAt: m.startsAt }, { seen: stamp() });
    return { id: m.id };
  }
  if (what === "host") {
    const m = find(meetings, b.id);
    if (!m.zoomId) throw no(409, "no_meeting");
    if (m.status !== "In session" && (m.status !== "Planned" || Math.abs(Date.parse(m.startsAt!) - Date.now()) > 8 * 3_600_000)) throw no(409, "not_the_day");
    return { url: `https://zoom.us/s/${m.zoomId}?zak=sample`, pass: m.zoomPass };
  }
  if (what === "motion") {
    const make = () => { const x = blank(String(b.way)); x.meetingId = b.way === "Meeting" ? find(meetings, b.meetingId).id : null; return x; };
    const isNew = !b.id;
    if (isNew && typeof b.saveKey === "string" && keys.has(b.saveKey)) return { id: keys.get(b.saveKey)! };
    const x = isNew ? make() : find(motions, b.id);
    if (x.state !== "Draft") throw no(409, "motion_locked");
    const i = b.itemId ? find(items, b.itemId) : null;
    if (i && (i.disposition === "Approved" || i.disposition === "Not approved")) throw no(409, "item_decided");
    if (i && !i.wording) throw no(409, "item_needs_wording");
    if (b.minutesOfId && find(meetings, b.minutesOfId).minutesStatus !== "With the board") throw no(409, "minutes_not_out");
    if (b.movedById && b.movedById === b.secondedById) throw no(400, "same_person");
    if (b.setNeeded && !b.neededWhy) throw no(400, "needed_why_required");
    if (!i && !b.wording) throw no(400, "bad_details");
    Object.assign(x, { itemId: i?.id ?? null, itemRevision: i?.revision ?? null, minutesOfId: b.minutesOfId ?? null, minutesVersion: b.minutesOfId ? find(meetings, b.minutesOfId).minutesVersion : 0, wording: i?.wording ?? b.wording, movedById: b.movedById ?? null, secondedById: b.secondedById ?? null, setNeeded: b.setNeeded ?? null, neededWhy: b.neededWhy ?? null, dueOn: b.dueOn ?? null });
    if (isNew) { motions.push(x); if (typeof b.saveKey === "string") keys.set(b.saveKey, x.id); }
    return { id: x.id };
  }
  if (what === "open") {
    const x = find(motions, b.id);
    if (x.state !== "Draft") throw no(409, "motion_locked");
    if (x.way === "Written") {
      if (directors().some((s) => !s.open || !s.personId)) throw no(409, "director_without_account");
      Object.assign(x, { inOffice: directors().length, needed: directors().length });
    } else {
      const m = find(meetings, x.meetingId), there = present(m.id);
      if (m.status !== "In session") throw no(409, "not_in_session");
      if (!x.movedById || !x.secondedById) throw no(409, "mover_required");
      if (there.length < quorum(m)) throw no(409, "no_quorum");
      if (!there.includes(x.movedById) || !there.includes(x.secondedById)) throw no(409, "mover_not_present");
      if (motions.some((y) => y.meetingId === m.id && y.state === "Open")) throw no(409, "vote_open");
      x.inOffice = m.inOffice;
    }
    Object.assign(x, { state: "Open", openedAt: at(0) });
    return { id: x.id };
  }
  if (what === "vote") {
    const x = find(motions, b.id), s = find(seats, b.seatId);
    if (x.votes.some((v) => v.seatId === s.id && !v.bySecretary)) throw no(409, "voted_already");
    if (x.way !== "Meeting" || x.state !== "Open") throw no(409, "vote_closed");
    if (!present(x.meetingId!).includes(s.id)) throw no(409, "not_present");
    cast(x, s.id, String(b.vote), true);
    return { id: x.id };
  }
  if (what === "close") {
    const x = find(motions, b.id);
    if (x.state !== "Open") throw no(409, "vote_closed");
    if (x.way === "Meeting") {
      const m = find(meetings, x.meetingId), there = present(m.id);
      if (there.length < quorum(m)) throw no(409, "no_quorum");
      if (there.some((s) => !x.votes.some((v) => v.seatId === s))) throw no(409, "votes_missing");
      x.present = new Set([...there, ...x.votes.map((v) => v.seatId)]).size;
    }
    finish(x);
    return { id: x.id };
  }
  if (what === "withdraw") {
    const x = find(motions, b.id);
    if (x.state !== "Draft" && x.state !== "Open") throw no(409, "vote_closed");
    Object.assign(x, { state: "Withdrawn", closedAt: at(0) });
    return { id: x.id };
  }
  if (what === "minutes") {
    const m = find(meetings, b.id);
    if (m.status !== "Ended") throw no(409, "not_ended");
    unlocked(m);
    Object.assign(m, b.out ? { minutesStatus: "With the board", minutesVersion: m.minutesVersion + 1, minutesSentOn: at(0) } : { minutesStatus: "Draft" }, { seen: stamp() });
    return { id: m.id };
  }
  if (what === "settle") { const r = replies.find((x) => x.id === b.id); if (!r) throw no(404, "not_found"); r.settled = b.settled; return { id: r.meetingId as string }; }
  if (what === "approved") {
    const m = find(meetings, b.id);
    if (m.status !== "Ended") throw no(409, "not_ended");
    unlocked(m);
    if (String(b.on) > ymd(0)) throw no(400, "bad_date");
    Object.assign(m, { minutesStatus: "Approved", minutesApprovedOn: b.on, minutesBasis: b.basis, seen: stamp() });
    return { id: m.id };
  }
  if (what === "file") {
    const m = find(meetings, b.id);
    if (m.minutesStatus !== "Approved" && m.minutesStatus !== "Filed") throw no(409, "minutes_not_approved");
    Object.assign(m, { minutesStatus: "Filed", minutesRecord: b.url, seen: stamp() });
    return { id: m.id };
  }
  if (what === "consent") { const x = find(motions, b.id); if (x.way !== "Written" || x.state !== "Closed") throw no(409, "bad_change"); x.recordUrl = String(b.url); return { id: x.id }; }
  if (what === "item") {
    const { id: which, saveKey, wording, ...rest } = b;
    const i = which ? find(items, which) : find(items, once(saveKey, () => { items.unshift({ ...items[1], id: id(), topic: "", sponsor: null, requestedOutcome: null, recommendation: null, alternatives: null, impact: null, evidenceUrl: null, neededBy: null, wording: null, revision: 0, meetingId: null, disposition: null, createdAt: at(0) }); return items[0].id; }));
    if (wording && wording !== i.wording) {
      if (motions.some((x) => x.itemId === i.id && (x.state === "Open" || x.result === "Carried"))) throw no(409, "wording_voted");
      Object.assign(i, { wording, revision: i.revision + 1 });
    }
    Object.assign(i, rest);
    return { id: i.id };
  }
  if (what === "agenda") {
    const i = find(items, b.id);
    if (b.meetingId && ["Ended", "Cancelled"].includes(find(meetings, b.meetingId).status)) throw no(409, "not_in_session");
    if (motions.some((x) => x.itemId === i.id && x.state === "Open")) throw no(409, "vote_open");
    i.meetingId = (b.meetingId as string | null) ?? null;
    return { id: i.id };
  }
  if (what === "assign") {
    for (const s of b.seatIds as string[]) {
      const had = tasks.find((t) => t.itemId === b.id && t.seatId === s);
      if (!had) tasks.push(task({ kind: "Review", itemId: find(items, b.id).id, seatId: find(seats, s).id, dueOn: (b.dueOn as string | null) ?? null }));
      else if (!had.doneOn) had.dueOn = (b.dueOn as string | null) ?? null;
    }
    return { id: b.id as string };
  }
  if (what === "task") {
    const t = b.id ? find(tasks, b.id) : find(tasks, once(b.saveKey, () => { const x = task({ meetingId: find(meetings, b.meetingId).id }); tasks.push(x); return x.id; }));
    if (t.doneOn) throw no(409, "done_already");
    if (!b.what || (!b.seatId && !b.person)) throw no(400, "bad_details");
    Object.assign(t, { what: b.what, seatId: b.seatId ?? null, person: b.seatId ? null : b.person, dueOn: b.dueOn ?? null });
    return { id: t.id };
  }
  if (what === "done") return done(me, b);
  if (what === "drop") { const t = find(tasks, b.id); if (t.doneOn || t.answer) throw no(409, "done_already"); tasks = tasks.filter((x) => x !== t); return { id: t.id }; }
  if (what === "outcome") {
    const x = find(motions, b.id), i = find(items, x.itemId), m = x.meetingId ? find(meetings, x.meetingId) : null;
    if (x.state !== "Closed") throw no(409, "vote_not_closed");
    if (m ? m.minutesStatus !== "Filed" : x.result !== "Carried" || !x.recordUrl) throw no(409, "record_not_filed");
    Object.assign(i, { disposition: x.result === "Carried" ? "Approved" : "Not approved", decidedOn: ymd(0), recordUrl: m ? m.minutesRecord : x.recordUrl });
    return { id: i.id };
  }
  if (what === "about") { const s = find(seats, b.id); Object.assign(s, { title: b.title ?? null, bio: b.bio ?? null }); return { id: s.id }; }
  if (what === "account") {
    const s = find(seats, b.id);
    if (b.open && !b.contactId) throw no(400, "person_required");
    if (b.open && !s.verified) throw no(409, "seat_not_verified");
    if (b.contactId && seats.some((x) => x !== s && x.personId === b.contactId)) throw no(409, "person_has_seat");
    Object.assign(s, { personId: b.contactId ?? null, person: b.contactId ? s.person ?? s.name : null, open: b.open });
    return { id: s.id };
  }
  throw no(404, "not_found");
}
/** Who at WCF can be given what the board approved: for the Secretary only. */
export function sampleOwners(me: Me): Raw {
  if (!secretary(me)) throw no(403, "forbidden");
  return { owners: mockStaff().staff.map(({ id: userId, name }) => ({ id: userId, name })) };
}
function done(me: Me, b: Raw): Raw {
  const t = find(tasks, b.id);
  if (!sees(me) && t.seatId !== me!.id) throw no(404, "not_found");
  t.doneOn = b.done ? t.doneOn ?? ymd(0) : null;
  if (b.done) t.answer = (b.answer as string | null) ?? null;
  return { id: t.id };
}

/** One step by a board member, from their own account. */
export function sampleBoardAct(what: string, me: SeatRow, b: Raw): void {
  start();
  if (what === "say") { once(b.saveKey, () => { const m = { id: id(), text: b.text, seatId: me.id, role: null, itemId: b.itemId ?? null, meetingId: b.meetingId ?? null, at: at(0) }; chat.push(m); return m.id; }); return; }
  if (what === "seen") { if (!me.seenAt || String(b.at) > me.seenAt) me.seenAt = String(b.at); return; }
  if (what === "done") { done(me, b); return; }
  if (what === "bio") { me.bio = (b.bio as string | null) ?? null; return; }
  if (what === "plan" || what === "here" || what === "reply") {
    const m = meetingOf(b.id, me);
    if (what === "plan") { if (m.status !== "Planned") throw no(409, "changed"); place(m.id, me.id).plan = String(b.plan); return; }
    if (what === "here") { if (m.status !== "In session") throw no(409, "not_in_session"); place(m.id, me.id).hereAt ??= at(0); return; }
    if (m.minutesStatus !== "With the board" || b.version !== m.minutesVersion) throw no(409, "minutes_changed");
    replies = [...replies.filter((r) => !(r.meetingId === m.id && r.seatId === me.id && r.version === m.minutesVersion)), { id: id(), meetingId: m.id, seatId: me.id, version: m.minutesVersion, answer: b.answer, note: b.note ?? null, settled: false, at: at(0) }];
    return;
  }
  if (!me.voting) throw no(403, "not_a_voter");
  const x = find(motions, b.id);
  if (x.state !== "Open" || x.way !== (what === "sign" ? "Written" : "Meeting")) throw no(409, "vote_closed");
  if (what === "vote") {
    if (!present(x.meetingId!).includes(me.id)) throw no(409, "not_present");
    cast(x, me.id, String(b.vote), false);
    return;
  }
  cast(x, me.id, b.yes ? "Signed" : "Declined", false, b.yes ? String(b.name) : null);
  if (directors().every((s) => x.votes.some((v) => v.seatId === s.id && v.vote === "Signed"))) finish(x);
}
