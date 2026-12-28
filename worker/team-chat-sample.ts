// A made-up Team chat for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with (WCF_AppTeamChat).
// It keeps the same rules for who sees what, so DEV_MOCK_TRACK shows it as someone on a track. Nobody here is real.

import { chatLate, type ChatTo, type ChatView } from "../src/lib/team-chat";
import { TRACK_KEYS, isTrackKey, type TrackKey } from "../src/lib/tracks";
import { mockStaff, todayEt } from "./mock";
import { SalesforceError } from "./salesforce";
import { addDays } from "../src/lib/format";
import type { Env } from "./types";

interface Said { id: string; by: string; text: string | null; at: string }
interface Row extends Said { to: ChatTo; personId: string | null; todo: boolean; due: string | null; doneOn: string | null; doneById: string | null; removed: boolean; lastOn: string; answers: Said[] }

const ME = "005SAMPLE000000001", COORDINATOR = "005SAMPLE000000002", TRAINER = "005SAMPLE000000003";
const hours = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString();
let made = 100;
const nextId = () => `a2TSAMPLE${String(++made).padStart(6, "0")}`;
const row = (n: number, by: string, to: ChatTo, text: string, ago: number, more: Partial<Row> = {}): Row => ({
  id: `a2TSAMPLE${String(n).padStart(6, "0")}`, by, text, at: hours(ago), to, personId: null, todo: false, due: null, doneOn: null, doneById: null, removed: false, answers: [],
  lastOn: more.answers?.length ? more.answers[more.answers.length - 1].at : hours(ago), ...more,
});
const said = (n: number, by: string, text: string, ago: number): Said => ({ id: `a2TSAMPLE${String(n).padStart(6, "0")}`, by, text, at: hours(ago) });

let rows: Row[] | null = null, read: string = hours(5);
const keys = new Map<string, string>();
const store = (): Row[] => (rows ??= [
  row(1, COORDINATOR, "person", "Can you check the coffee order for Saturday? I think we're short two boxes.", 1.5, { personId: ME, todo: true, due: addDays(todayEt(), 2) }),
  row(2, TRAINER, "leadership", "The trailer tire is low again. Can someone book it in before the next event?", 28, { todo: true, due: addDays(todayEt(), -1), answers: [said(21, COORDINATOR, "I know a shop near the office. I'll send you the number.", 26)] }),
  row(3, COORDINATOR, "everyone", "The office is closed Friday. Mail goes out Thursday by noon.", 4, {
    answers: [said(31, TRAINER, "Thanks. I'll pick up the mail bin on my way in.", 3.5), said(32, ME, "Good to know.", 3), said(33, COORDINATOR, "The spare key is with me if anyone needs in.", 2.5), said(34, TRAINER, "I do. I'll call you.", 2)],
  }),
  row(4, ME, "k9", "Please bring the banner stand back to the office when you can.", 50, { todo: true, answers: [said(41, TRAINER, "It's in my truck. I'll bring it Monday.", 47)] }),
  row(5, ME, "community", "Who has the box of name tags from the last pack-out?", 75, { todo: true, doneOn: hours(70), doneById: COORDINATOR, answers: [said(51, COORDINATOR, "Found it. It's on the shelf by the door.", 70)] }),
]);

const myTrack = (env: Env): TrackKey | null => (isTrackKey(env.DEV_MOCK_TRACK) ? env.DEV_MOCK_TRACK : null);
const name = (id: string | null) => mockStaff().staff.find((s) => s.id === id)?.name ?? null;
const sees = (r: Row, track: TrackKey | null): boolean =>
  r.by === ME || r.personId === ME || r.to === "everyone" || (r.to !== "person" && (track ? r.to === track : true));
/** Tracks somebody in the sample is on: the others' asks fall to leadership. */
const manned = () => new Set(mockStaff().staff.map((s) => s.track));
const forMe = (r: Row, track: TrackKey | null): boolean =>
  r.personId === ME || (track ? r.to === track : r.to === "leadership" || TRACK_KEYS.some((t) => t === r.to && !manned().has(t)));

function view(env: Env, show: ChatView): Row[] {
  const track = myTrack(env), all = store().filter((r) => sees(r, track));
  if (show === "all") return all.sort((a, b) => b.lastOn.localeCompare(a.lastOn));
  const asks = all.filter((r) => r.todo && !r.removed);
  if (show === "done") return asks.filter((r) => r.doneOn).sort((a, b) => b.doneOn!.localeCompare(a.doneOn!));
  return asks.filter((r) => !r.doneOn && (show === "asked" ? r.by === ME : forMe(r, track))).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.at.localeCompare(b.at));
}
const words = (s: Said) => ({ id: s.id, who: name(s.by), mine: s.by === ME, text: s.text, at: s.at });
const thread = (r: Row) => ({
  ...words(r), to: r.to, personId: r.personId, person: name(r.personId), todo: r.todo, due: r.due, doneOn: r.doneOn, doneBy: name(r.doneById), removed: r.removed, lastOn: r.lastOn,
  answers: r.answers.map(words), answered: r.answers.length,
});

export function sampleChat(env: Env, show: ChatView, n: number): unknown {
  const got = view(env, show);
  return {
    people: mockStaff().staff.filter((s) => s.id !== ME).map((s) => ({ id: s.id, name: s.name, track: s.track })), track: myTrack(env),
    threads: got.slice(0, n).map(thread), total: got.length, waiting: view(env, "me").length,
  };
}
/** The rows Home and "Everything waiting" get (WCF_AppTodo). */
export const sampleAsks = (track: TrackKey | null): unknown[] =>
  store().filter((r) => r.todo && !r.doneOn && !r.removed && sees(r, track) && forMe(r, track)).map((r) => ({
    id: r.id, who: name(r.by), to: r.to, since: new Date(r.at).toLocaleDateString("en-CA", { timeZone: "America/New_York" }), due: r.due, late: chatLate(r, todayEt()),
  }));

const no = (code: string) => new SalesforceError("bad_request", code, code);
export function sampleChatSave(env: Env, step: "post" | "reply" | "done" | "remove" | "read" | "news", b: Record<string, unknown>): unknown {
  const track = myTrack(env), all = store(), now = new Date().toISOString(), key = typeof b.key === "string" ? b.key : "";
  const news = () => all.filter((r) => sees(r, track)).flatMap((r) => [...(r.removed ? [] : [r]), ...r.answers]).filter((s) => s.by !== ME && s.at > read).length;
  if (step === "news") return { news: news() };
  if (step === "read") { if (String(b.at) > read) read = String(b.at); return { news: news() }; }
  if (step === "post") {
    const had = all.find((r) => r.id === keys.get(key));
    if (had) return { thread: thread(had) };
    if (b.to === "person" && (b.person === ME || !name(String(b.person)))) throw no("bad_person");
    if (typeof b.due === "string" && b.due < todayEt()) throw no("bad_date");
    const r: Row = { id: nextId(), by: ME, text: String(b.text), at: now, to: b.to as ChatTo, personId: (b.person as string | null) ?? null, todo: b.todo === true, due: (b.due as string | null) ?? null, doneOn: null, doneById: null, removed: false, lastOn: now, answers: [] };
    all.push(r);
    keys.set(key, r.id);
    return { thread: thread(r), ...(r.todo ? { tell: ["sample.staff@example.com"] } : {}) };
  }
  if (step === "remove") {
    const top = all.find((r) => r.id === b.id && r.by === ME), over = all.find((r) => r.answers.some((a) => a.id === b.id && a.by === ME));
    if (over) over.answers = over.answers.filter((a) => a.id !== b.id);
    else if (top) { top.removed = true; top.text = null; } else throw new SalesforceError("not_found", "not_found", "not_found");
    rows = all.filter((r) => !r.removed || r.answers.length > 0);
    return { ok: true };
  }
  const r = all.find((x) => x.id === b.id && sees(x, track));
  if (!r) throw new SalesforceError("not_found", "not_found", "not_found");
  if (r.removed) throw no("gone");
  if (step === "done") {
    if (!r.todo) throw no("gone");
    if ((b.done === true) !== (r.doneOn !== null)) { r.doneOn = b.done === true ? now : null; r.doneById = b.done === true ? ME : null; }
  } else if (!keys.has(key)) {
    r.answers.push({ id: nextId(), by: ME, text: String(b.text), at: now });
    r.lastOn = now;
    keys.set(key, r.id);
  }
  return { thread: thread(r) };
}
