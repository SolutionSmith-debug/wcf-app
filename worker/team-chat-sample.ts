// A made-up Team chat for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with (WCF_AppTeamChat).
// It keeps the same rules for who sees what, so DEV_MOCK_TRACK shows it as someone on a track. Nobody here is real.

import { chatLate, type ChatStep, type ChatTo } from "../src/lib/team-chat";
import { TRACK_KEYS, isTrackKey, type TrackKey } from "../src/lib/tracks";
import { mockStaff, todayEt } from "./mock";
import { SalesforceError } from "./salesforce";
import type { SalesforceList } from "./team-chat-people";
import { addDays } from "../src/lib/format";
import type { Env } from "./types";

interface Said { id: string; by: string; text: string | null; at: string }
interface Task extends Said { due: string | null; doneOn: string | null; doneById: string | null; steps: { by: string; at: string; done: boolean }[] }
/** todo: the message itself asks for something. tasks: what was added under it. */
interface Row extends Said { to: ChatTo; personId: string | null; todo: Task | null; tasks: Task[]; removed: boolean; lastOn: string; answers: Said[] }

const ME = "005SAMPLE000000001", COORDINATOR = "005SAMPLE000000002", TRAINER = "005SAMPLE000000003";
const hours = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString();
let made = 100;
const nextId = () => `a2TSAMPLE${String(++made).padStart(6, "0")}`;
const said = (n: number, by: string, text: string, ago: number): Said => ({ id: `a2TSAMPLE${String(n).padStart(6, "0")}`, by, text, at: hours(ago) });
/** steps: who checked it off or opened it again, and how many hours ago. The last one decides how it stands. */
const task = (s: Said, due: number | null, ...steps: [by: string, done: boolean, ago: number][]): Task => {
  const last = steps.at(-1);
  return { ...s, due: due === null ? null : addDays(todayEt(), due), doneOn: last?.[1] ? hours(last[2]) : null, doneById: last?.[1] ? last[0] : null, steps: steps.map(([by, done, ago]) => ({ by, done, at: hours(ago) })) };
};
const row = (s: Said, to: ChatTo, more: Partial<Row> = {}): Row => {
  const r: Row = { ...s, to, personId: null, todo: null, tasks: [], removed: false, answers: [], lastOn: s.at, ...more };
  return { ...r, lastOn: [s.at, ...r.answers.map((a) => a.at), ...r.tasks.map((t) => t.at)].sort().at(-1)! };
};

let rows: Row[] | null = null, read = { board: hours(2.2), rest: hours(5) };
const keys = new Map<string, string>();
const FLYER = said(1, COORDINATOR, "Can you look over the flyer before it goes to the printer?", 1.5), TIRE = said(2, TRAINER, "The trailer tire is low again. Can someone book it in before the next event?", 28);
const STAND = said(4, ME, "Please bring the banner stand back to the office when you can.", 50), TAGS = said(5, ME, "Who has the box of name tags from the last pack-out?", 75);
const store = (): Row[] => (rows ??= [
  row(said(6, ME, "Saturday's pack-out: let's sort out who brings what.", 5), "leadership", {
    tasks: [
      task(said(61, ME, "Order four boxes of coffee", 4.9), 2, [COORDINATOR, true, 3.2]),
      task(said(62, ME, "Bring six folding tables", 4.8), 4, [COORDINATOR, true, 3.1], [ME, false, 2.6]),
      task(said(63, COORDINATOR, "Find the name tags", 4.5), null),
    ],
    answers: [said(64, COORDINATOR, "Coffee is ordered. Pickup is Saturday at 7:30.", 3.2), said(65, ME, "Thanks. We only have four tables, so I opened that one again.", 2.6), said(66, COORDINATOR, "I'll ask the church for two more.", 2)],
  }),
  row(FLYER, "person", { personId: ME, todo: task(FLYER, 1), answers: [said(11, ME, "Looking now. Is the start time 9 or 9:30?", 1.3), said(12, COORDINATOR, "9:30. I fixed it on page one.", 1.1)] }),
  row(TIRE, "leadership", { todo: task(TIRE, -1), answers: [said(21, COORDINATOR, "I know a shop near the office. I'll send you the number.", 26)] }),
  row(said(3, COORDINATOR, "The office is closed Friday. Mail goes out Thursday by noon.", 4), "everyone", {
    answers: [said(31, TRAINER, "Thanks. I'll pick up the mail bin on my way in.", 3.5), said(32, ME, "Good to know.", 3), said(33, COORDINATOR, "The spare key is with me if anyone needs in.", 2.5), said(34, TRAINER, "I do. I'll call you.", 2)],
  }),
  row(said(7, TRAINER, "Two of the new vests came in the wrong size. I'm sending them back this week.", 23), "everyone", { answers: [said(71, ME, "Thanks for catching that.", 22)] }),
  row(said(8, ME, "Holiday cards are in the front office. Sign them when you're in, please.", 52), "everyone", { answers: [said(81, COORDINATOR, "Signed. I left two pens with them.", 49)] }),
  row(STAND, "k9", { todo: task(STAND, null), answers: [said(41, TRAINER, "It's in my truck. I'll bring it Monday.", 47)] }),
  row(TAGS, "community", { todo: task(TAGS, null, [COORDINATOR, true, 70]), answers: [said(51, COORDINATOR, "Found it. It's on the shelf by the door.", 70)] }),
]);

const myTrack = (env: Env): TrackKey | null => (isTrackKey(env.DEV_MOCK_TRACK) ? env.DEV_MOCK_TRACK : null);
const name = (id: string | null) => mockStaff().staff.find((s) => s.id === id)?.name ?? null;
const sees = (r: Row, track: TrackKey | null): boolean =>
  r.by === ME || r.personId === ME || r.to === "everyone" || (r.to !== "person" && (track ? r.to === track : true));
/** Tracks somebody in the sample is on: the others' asks fall to leadership. */
const manned = () => new Set(mockStaff().staff.map((s) => s.track));
const forMe = (r: Row, t: Task, track: TrackKey | null): boolean =>
  r.to === "person" ? t.by !== ME : track ? r.to === track : r.to === "leadership" || TRACK_KEYS.some((k) => k === r.to && !manned().has(k));
const tasksOf = (r: Row): Task[] => [...(r.todo && !r.removed ? [r.todo] : []), ...r.tasks];
const seen = (track: TrackKey | null) => store().filter((r) => sees(r, track));

function todo(env: Env, show: Exclude<SalesforceList, "all" | "board">): { r: Row; t: Task }[] {
  const track = myTrack(env), all = seen(track).flatMap((r) => tasksOf(r).map((t) => ({ r, t })));
  if (show === "done") return all.filter(({ t }) => t.doneOn).sort((a, b) => b.t.doneOn!.localeCompare(a.t.doneOn!));
  return all.filter(({ r, t }) => !t.doneOn && (show === "asked" ? t.by === ME : forMe(r, t, track))).sort((a, b) => (a.t.due ?? "9999").localeCompare(b.t.due ?? "9999") || a.t.at.localeCompare(b.t.at));
}
const words = (s: Said) => ({ id: s.id, who: name(s.by), mine: s.by === ME, text: s.text, at: s.at });
const line = (t: Task) => ({ ...words(t), due: t.due, doneOn: t.doneOn, doneBy: name(t.doneById), steps: t.steps.map((s): ChatStep => ({ who: name(s.by) ?? "Someone", at: s.at, done: s.done })) });
const thread = (r: Row) => ({
  ...words(r), to: r.to, personId: r.personId, person: name(r.personId), removed: r.removed, lastOn: r.lastOn, tasks: tasksOf(r).map(line), answers: r.answers.map(words), answered: r.answers.length,
});

const news = (track: TrackKey | null, board: boolean): number =>
  seen(track).filter((r) => (r.to === "everyone") === board).flatMap((r) => [...(r.removed ? [] : [r]), ...r.answers, ...r.tasks]).filter((s) => s.by !== ME && s.at > (board ? read.board : read.rest)).length;

export function sampleChat(env: Env, show: SalesforceList, n: number): unknown {
  const people = mockStaff().staff.filter((s) => s.id !== ME).map((s) => ({ id: s.id, name: s.name, track: s.track })), track = myTrack(env), waiting = todo(env, "me").length;
  const board = seen(track).filter((r) => r.to === "everyone"), last = board.flatMap((r) => [...(r.removed ? [] : [r]), ...r.answers]).sort((a, b) => b.at.localeCompare(a.at))[0];
  const from = { news: news(track, true) + news(track, false), board: { total: board.length, news: news(track, true), who: last ? name(last.by) : null, mine: last?.by === ME, at: last?.at ?? null } };
  if (show === "all" || show === "board") {
    const got = (show === "board" ? board : seen(track).filter((r) => r.to !== "everyone")).sort((a, b) => b.lastOn.localeCompare(a.lastOn));
    return { people, track, waiting, ...from, tasks: [], threads: got.slice(0, n).map(thread), total: got.length };
  }
  const got = todo(env, show), shown = got.slice(0, n);
  return { people, track, waiting, ...from, tasks: shown.map(({ t }) => t.id), threads: [...new Set(shown.map(({ r }) => r))].map(thread), total: got.length };
}
/** The rows Home and "Everything waiting" get (WCF_AppTodo). */
export const sampleAsks = (track: TrackKey | null): unknown[] =>
  seen(track).flatMap((r) => tasksOf(r).filter((t) => !t.doneOn && forMe(r, t, track)).map((t) => ({
    id: t.id, who: name(t.by), to: r.to, since: new Date(t.at).toLocaleDateString("en-CA", { timeZone: "America/New_York" }), due: t.due, late: chatLate(t, todayEt()),
  })));

const no = (code: string) => new SalesforceError("bad_request", code, code), missing = () => new SalesforceError("not_found", "not_found", "not_found");
export function sampleChatSave(env: Env, step: "post" | "reply" | "task" | "done" | "remove" | "read" | "news", b: Record<string, unknown>): unknown {
  const track = myTrack(env), all = store(), now = new Date().toISOString(), key = typeof b.key === "string" ? b.key : "";
  const left = () => ({ news: news(track, true) + news(track, false) });
  if (step === "news") return left();
  if (step === "read") { const k = b.board === true ? "board" : "rest"; if (String(b.at) > read[k]) read[k] = String(b.at); return left(); }
  if (typeof b.due === "string" && b.due < todayEt()) throw no("bad_date");
  const mine = (): Said => ({ id: nextId(), by: ME, text: String(b.text), at: now }), asked = (s: Said): Task => ({ ...s, due: (b.due as string | null) ?? null, doneOn: null, doneById: null, steps: [] });
  if (step === "post") {
    const had = all.find((r) => r.id === keys.get(key));
    if (had) return { thread: thread(had) };
    if (b.to === "person" && (b.person === ME || !name(String(b.person)))) throw no("bad_person");
    const s = mine(), r = row(s, b.to as ChatTo, { personId: (b.person as string | null) ?? null, todo: b.todo === true ? asked(s) : null });
    all.push(r);
    keys.set(key, r.id);
    return { thread: thread(r), ...(r.todo ? { tell: ["sample.staff@example.com"] } : {}) };
  }
  if (step === "remove") {
    const top = all.find((r) => r.id === b.id && r.by === ME), over = all.find((r) => [...r.answers, ...r.tasks].some((a) => a.id === b.id && a.by === ME));
    if (over) { over.answers = over.answers.filter((a) => a.id !== b.id); over.tasks = over.tasks.filter((a) => a.id !== b.id); }
    else if (top) { top.removed = true; top.text = null; } else throw missing();
    rows = all.filter((r) => !r.removed || r.answers.length + r.tasks.length > 0);
    return { ok: true };
  }
  if (step === "done") {
    const r = seen(track).find((x) => x.id === b.id || x.tasks.some((t) => t.id === b.id)), t = r && tasksOf(r).find((x) => x.id === b.id);
    if (!r) throw missing();
    if (!t) throw no("gone");
    if ((b.done === true) !== (t.doneOn !== null)) { t.doneOn = b.done === true ? now : null; t.doneById = b.done === true ? ME : null; t.steps.push({ by: ME, at: now, done: b.done === true }); }
    return { thread: thread(r) };
  }
  const r = seen(track).find((x) => x.id === b.id);
  if (!r) throw missing();
  if (r.removed) throw no("gone");
  if (!keys.has(key)) {
    const s = mine();
    if (step === "task") { if (r.to === "everyone") throw no("bad_request"); r.tasks.push(asked(s)); } else r.answers.push(s);
    r.lastOn = now;
    keys.set(key, r.id);
  }
  return { thread: thread(r) };
}
