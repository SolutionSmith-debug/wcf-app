// What WCF_MemberMessages in Salesforce would answer, for the app's tests: private messages between two classmates or two
// graduates. The
// people, the blocks, the switches and each member's own choices are the community's (forum-fake.ts). It keeps the same
// rules, and adds fields Salesforce must never send, so the tests can prove the app drops them.
import { json } from "./member-helpers";
import { choicesOf, ff } from "./forum-fake";
import { REPORT_CONTEXT } from "../src/lib/messages";
import { copyOf } from "./workouts-fake";

export const MESSAGES_PATH = "/services/apexrest/wcfmembermessages/v1/";

interface Talk { id: string; a: string; b: string; open?: boolean; readA: number; readB: number }
interface Message { id: string; talk: string; from: string; text: string; workout?: string | null; at: number; status: "shown" | "hidden" | "removed"; reports: { by: string; reason: string; open: boolean }[] }
export const mf = {
  talks: [] as Talk[],
  messages: [] as Message[],
  calls: [] as { route: string; body: Record<string, unknown> }[],
  /** Refuse the next call with this code (409). */
  refuse: null as string | null,
  page: 50,
};
export function resetMessages() {
  mf.talks = [];
  mf.messages = [];
  mf.calls = [];
  mf.refuse = null;
  mf.page = 50;
}
const pad = (n: number) => String(n).padStart(4, "0");

/** A conversation as if it had been written earlier: who starts, who with, and [from the starter?, the words] in order. */
export function talk(a: string, b: string, lines: [boolean, string][]): Talk {
  const t: Talk = { id: `a2TWK00000TALK${pad(mf.talks.length + 1)}`, a, b, readA: 0, readB: 0 };
  mf.talks.push(t);
  for (const [first, text] of lines) write(t, first ? a : b, text);
  return t;
}
function write(t: Talk, from: string, text: string): Message {
  const n = mf.messages.length + 1;
  const m: Message = { id: `a2MWK00000MESG${pad(n)}`, talk: t.id, from, text, at: Date.UTC(2026, 11, 21, 12, 0, 0) + n * 60_000, status: "shown", reports: [] };
  mf.messages.push(m);
  return m;
}

const no = (code: string, status = 404) => json({ error: code }, status);
const graduate = (id: string) => ff.people.get(id)?.graduate === true;
const classOf = (id: string) => ff.people.get(id)?.classId ?? null;
const member = (id: string) => graduate(id) || classOf(id) !== null;
const peers = (a: string, b: string) => a !== b && ((graduate(a) && graduate(b)) || (classOf(a) !== null && classOf(a) === classOf(b)));
const blocked = (a: string, b: string) => ff.blocks.has(`${a}>${b}`) || ff.blocks.has(`${b}>${a}`);
/** Someone on the open to contact list: a coach or an alum who chose it, with messages on. */
const openTo = (o: string) => ff.openTo.has(o) && (graduate(o) || ff.coaches.has(o));
const reachable = (me: string, o: string) => (peers(me, o) || (me !== o && member(me) && openTo(o)) || mf.talks.some((t) => t.open && [t.a, t.b].includes(me) && [t.a, t.b].includes(o))) && choicesOf(o).on && !blocked(me, o);
const card = (id: string) => {
  const p = ff.people.get(id)!;
  return { person: id, first: p.first, initial: p.last.slice(0, 1), photo: p.photo, lastName: p.last, email: "leak@example.org" };
};
const inTalk = (t: Talk) => mf.messages.filter((m) => m.talk === t.id);
const view = (m: Message, me: string) =>
  ({ id: m.id, mine: m.from === me, hidden: m.status === "hidden", text: m.text, workout: m.workout ?? null, at: new Date(m.at).toISOString(), reported: m.reports.some((r) => r.by === me), reporters: m.reports.map((r) => r.by), from: m.from });
function state(me: string, o: string, t: Talk | undefined): "ok" | "wait" | "off" {
  if (!reachable(me, o)) return "off";
  const all = t ? inTalk(t) : [];
  return all.length && all.every((m) => m.from === me) ? "wait" : "ok";
}

export function messagesFake(u: URL, init?: RequestInit): Response {
  const route = `${init?.method ?? "GET"} ${u.pathname.slice(MESSAGES_PATH.length)}`;
  const b = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : { contact: u.searchParams.get("contact") };
  mf.calls.push({ route, body: b });
  const me = String(b.contact);
  if (!ff.people.has(me)) return no("not_found");
  const yes = (o: Record<string, unknown>) => json({ contactId: ff.answerAs ?? me, ...o });
  const mine = choicesOf(me);
  if (route === "GET list") {
    const live = member(me) && ff.settings.open && ff.settings.messages;
    const talks = mf.talks.filter((t) => t.a === me || t.b === me).filter((t) => (t.open || peers(t.a, t.b)) && !blocked(t.a, t.b));
    return yes({
      member: member(me), graduate: graduate(me), on: live, takes: mine.on, version: mine.version,
      // Sent whatever this member's own choice is, to prove the app shows nothing until they have read the words.
      talks: talks.map((t) => {
        const last = inTalk(t).filter((m) => m.status === "shown").at(-1), read = t.a === me ? t.readA : t.readB;
        return { ...card(t.a === me ? t.b : t.a), talk: t.id, at: last ? new Date(last.at).toISOString() : null, last: last?.text ?? null, mine: last?.from === me, unread: Boolean(last && last.from !== me && last.at > read) };
      }),
      people: [...ff.people.keys()].filter((p) => p !== me && reachable(me, p)).map(card),
      blocked: [...ff.blocks].filter((x) => x.startsWith(`${me}>`)).map((x) => card(x.split(">")[1])),
    });
  }
  if (route === "GET contacts") {
    const live = member(me) && ff.settings.open && ff.settings.messages;
    return yes({
      member: member(me), on: live, me: { may: graduate(me) || ff.coaches.has(me), open: ff.openTo.has(me), coach: ff.coaches.has(me), help: ff.openTo.get(me) ?? [], takes: mine.on, version: mine.version },
      people: [...ff.openTo.keys()].filter((p) => p !== me && openTo(p) && choicesOf(p).on && !blocked(me, p)).map((p) => ({ ...card(p), coach: ff.coaches.has(p), help: [...ff.openTo.get(p)!, "made up"], className: "LEAK" })),
    });
  }
  if (u.search || !member(me)) return no("not_found");
  if (route !== "POST block" && !(ff.settings.open && ff.settings.messages)) return no("closed", 409);
  if (mf.refuse) return no(mf.refuse, 409);
  if (route === "POST turn") {
    Object.assign(mine, { on: b.on === true, ...(b.on ? { version: String(b.version) } : {}) });
    return yes({ takes: mine.on });
  }
  if (route === "POST listed") {
    if (b.on && !(graduate(me) || ff.coaches.has(me))) return no("not_found");
    if (b.on && (!mine.on || mine.version !== b.version)) return no("off", 409);
    if (b.on) ff.openTo.set(me, b.help as string[]); else ff.openTo.delete(me);
    return yes({ open: b.on, help: b.help, person: me });
  }
  if (route === "POST block") {
    const p = String(b.person);
    if (!reachable(me, p) && !peers(me, p)) return no("not_found");
    if (b.on) ff.blocks.add(`${me}>${p}`); else ff.blocks.delete(`${me}>${p}`);
    return yes({ ok: true });
  }
  if (route === "POST report" || route === "POST remove") {
    const m = mf.messages.find((x) => x.id === b.message), t = m && mf.talks.find((x) => x.id === m.talk);
    if (!m || !t || (t.a !== me && t.b !== me)) return no("not_found");
    if (route === "POST remove") {
      if (m.from !== me) return no("not_found");
      m.status = "removed";
      return yes({ ok: true });
    }
    if (m.status !== "shown") return no("not_found");
    if (m.from === me) return no("own_post", 409);
    if (!m.reports.some((r) => r.by === me)) m.reports.push({ by: me, reason: String(b.reason), open: true });
    return yes({ ok: true, reportId: "a2RWK0000000LEAKAA" });
  }
  if (route !== "POST open" && route !== "POST send") return no("not_found");
  if (!mine.on || mine.version !== b.version) return no("off", 409);
  let t = mf.talks.find((x) => (b.talk ? x.id === b.talk : [x.a, x.b].includes(String(b.person))) && [x.a, x.b].includes(me));
  const o = t ? (t.a === me ? t.b : t.a) : String(b.person);
  if ((b.talk && !t) || !(peers(me, o) || reachable(me, o)) || blocked(me, o)) return no("not_found");
  if (route === "POST open") {
    const before = b.before as { at: number; id: string } | undefined;
    const all = t ? inTalk(t).filter((m) => m.status === "shown" || (m.status === "hidden" && m.from === me)).filter((m) => !before || m.at < before.at) : [];
    const page = all.slice(-mf.page);
    if (t) t[t.a === me ? "readA" : "readB"] = Date.now();
    return yes({ with: card(o), talk: t?.id ?? null, state: state(me, o, t), messages: page.map((m) => view(m, me)), more: all.length > page.length ? { at: page[0].at, id: page[0].id } : null });
  }
  const st = state(me, o, t);
  if (st !== "ok") return no(st === "off" ? "not_taking" : "wait_reply", 409);
  const plan = copyOf(me, b.workout);
  if (plan === undefined) return no("not_found");
  if (!t) t = Object.assign(talk(me, o, []), { open: !peers(me, o) });
  const m = write(t, me, String(b.text));
  m.workout = plan;
  return yes({ talk: t.id, message: view(m, me), state: state(me, o, t), support: ff.settings.supportNote && ff.settings.watchPhrases.some((w) => m.text.toLowerCase().includes(w)) });
}

/** What a moderator is sent: every message with an open report, and more of the conversation than the app may pass on. */
export function reportedMessages(): Record<string, unknown>[] {
  const line = (m: Message) => ({ from: { personId: m.from, name: `${ff.people.get(m.from)!.first} ${ff.people.get(m.from)!.last}`, email: "leak@example.org" }, text: m.text, workout: m.workout ?? null, at: new Date(m.at).toISOString(), status: m.status });
  return mf.messages.filter((m) => m.reports.some((r) => r.open)).map((m) => {
    const all = mf.messages.filter((x) => x.talk === m.talk), i = all.indexOf(m);
    return {
      id: m.id, ref: `MSG-${m.id.slice(-4)}`, talk: m.talk, ...line(m), before: all.slice(Math.max(0, i - REPORT_CONTEXT - 2), i).map(line), after: all.slice(i + 1).map(line),
      reports: m.reports.filter((r) => r.open).map((r) => ({ reason: r.reason, at: new Date(m.at).toISOString(), reporter: r.by, reporterName: "Leak Name" })),
    };
  });
}
