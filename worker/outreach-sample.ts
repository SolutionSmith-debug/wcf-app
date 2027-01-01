// Made-up outreach volunteers for local development (DEV_MOCK=1, localhost only), in the shapes Salesforce answers with
// (WCF_MemberOutreach and WCF_AppOutreachVolunteers). One set for both sides, so what the sample volunteer records shows on the staff
// pages. Riley Sample is the sample supporter's own sign-in. Nobody here is real.

import { mockInquiry, mockInquiryNote, withVolunteer } from "./mock";
import { SalesforceError } from "./salesforce";
import { todayEt } from "../src/lib/format";
import { VOLUNTEER_TERMS } from "../src/lib/member-events";
import { canHand, dayFrom, type OutreachInput, type OutreachWith, type TaskInput } from "../src/lib/volunteer-outreach";

type Raw = Record<string, unknown>;
interface Named { contact: string; active: boolean; since: string; endedOn: string | null; agreedOn: string | null }
interface Task { id: string; contact: string; title: string; details: string | null; due: string | null; fromWcf: boolean; inquiry: string | null; since: string; doneOn: string | null; note: string | null; gone: boolean }
interface Entry extends OutreachInput { id: string; contact: string; task: string | null; since: string; handledOn: string | null; handledBy: string | null; gone: boolean }

/** Who the sample people are: outreach-volunteers.ts hands it over. This file is read while the member side still loads, so it needs little from others. */
export const names: { of: (contact: string) => string | null } = { of: () => null };
const sampleDay = (n: number): string => dayFrom(todayEt(), n);
const ME = "Sample Staff", RILEY = "003SAMPLE0000009";
let set: { named: Named[]; tasks: Task[]; entries: Entry[] } | null = null, made = 0;
const id = (p: "task" | "entry"): string => `${p === "task" ? "a1T" : "a1E"}SAMPLE${String(++made).padStart(6, "0")}`;
const watched = (s: string): boolean => /sample watch phrase/i.test(s);
const no = (status: 403 | 404 | 409 | 400, why: string): SalesforceError => new SalesforceError(status === 403 ? "forbidden" : status === 404 ? "not_found" : status === 400 ? "bad_request" : "upstream", `sample ${status}`, why);
export const resetOutreachSample = (): void => { set = null; };

function build() {
  const named = (contact: string, days: number, more: Partial<Named> = {}): Named => ({ contact, active: true, since: sampleDay(-days), endedOn: null, agreedOn: sampleDay(-days + 1), ...more });
  const task = (contact: string, title: string, more: Partial<Task>): Task => ({ id: id("task"), contact, title, details: null, due: null, fromWcf: true, inquiry: null, since: sampleDay(-3), doneOn: null, note: null, gone: false, ...more });
  const entry = (contact: string, days: number, e: Partial<Entry> & Pick<Entry, "how" | "kind" | "who" | "result">): Entry =>
    ({ id: id("entry"), contact, day: sampleDay(-days), people: null, notes: null, wants: false, reach: null, task: null, since: sampleDay(-days), handledOn: null, handledBy: null, gone: false, ...e });
  const booth = task(RILEY, "Run the table at the spring fair", { since: sampleDay(-20), doneOn: sampleDay(-9), note: "Two people asked for more flyers." });
  return {
    named: [
      named(RILEY, 40), named("003SAMPLE0000101", 65), named("003SAMPLE0000103", 2, { agreedOn: null }), named("003SAMPLE0000105", 120, { active: false, endedOn: sampleDay(-30) }),
    ],
    tasks: [
      task(RILEY, "Answer a website inquiry", { inquiry: "a0XSAMPLE000008", details: "They'd like an email more than a call.", due: sampleDay(1), since: sampleDay(0) }),
      task(RILEY, "Bring flyers to the library", { details: "The box is at the front desk. Ask the library for the community board.", due: sampleDay(4) }),
      task(RILEY, "Go back to Maple Hardware", { fromWcf: false, due: sampleDay(-1), since: sampleDay(-8) }),
      booth,
      task(RILEY, "Make a list of coffee shops to visit", { fromWcf: false, since: sampleDay(-25), doneOn: sampleDay(-22) }),
      task("003SAMPLE0000101", "Call the three veterans posts on the list", { due: sampleDay(-3), since: sampleDay(-10) }),
      task("003SAMPLE0000105", "Check in with the fire station", { fromWcf: false, since: sampleDay(-50) }),
    ],
    entries: [
      entry(RILEY, 2, { how: "person", kind: "business", who: "Harbor Street Coffee", people: 2, result: "interested", notes: "The owner would put flyers and a donation jar by the register.", wants: true, reach: "The owner, mornings, (555) 010-4471" }),
      entry(RILEY, 8, { how: "person", kind: "business", who: "Maple Hardware", people: 1, result: "later", notes: "Busy week. Said to come back." }),
      entry(RILEY, 9, { how: "event", kind: "public", who: "Table at the spring fair", people: 40, result: "shared", task: booth.id }),
      entry(RILEY, 16, { how: "call", kind: "veterans", who: "Lakeside veterans post", result: "waiting", notes: "Left a voicemail." }),
      entry(RILEY, 24, { how: "message", kind: "community", who: "Lakeside Community Church", result: "interested", wants: true, reach: "The office, (555) 010-2290", handledOn: sampleDay(-21), handledBy: ME }),
      entry("003SAMPLE0000101", 5, { how: "call", kind: "responders", who: "Station 12", people: 1, result: "interested", notes: "They'd like someone to speak at a shift meeting.", wants: true, reach: "The captain, (555) 010-8120" }),
      entry("003SAMPLE0000105", 45, { how: "dropoff", kind: "business", who: "Corner Gym", people: 3, result: "shared" }),
    ],
  };
}
const store = () => (set ??= build());
const nameOf = (contact: string): string => (contact === RILEY ? "Riley Sample" : names.of(contact) ?? "Sample Volunteer");
const recordOf = (contact: string): Named | null => store().named.find((v) => v.contact === contact) ?? null;
/** The sample supporter's menu has the page (worker/member-me.ts). */
export const sampleNamed = (contact: string): boolean => recordOf(contact)?.active === true;

// ── what both sides read ─────────────────────────────────────────────────────

/** As the volunteer may see it: only while it is still WCF's open work. */
const inquiryOf = (t: Task) => (t.inquiry ? mockInquiry(t.inquiry) : null);
const openTasks = (contact: string): Task[] =>
  store().tasks.filter((t) => t.contact === contact && !t.doneOn && !t.gone && (!t.inquiry || inquiryOf(t)?.open)).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.since.localeCompare(b.since));
const doneOf = (contact: string) => store().tasks.filter((t) => t.contact === contact && t.doneOn && !t.gone).sort((a, b) => b.doneOn!.localeCompare(a.doneOn!))
  .map((t) => ({ id: t.id, title: t.title, fromWcf: t.fromWcf, inquiry: t.inquiry !== null, doneOn: t.doneOn, note: t.note }));
const entryOut = ({ gone: _g, contact: _c, since: _s, handledBy: _h, task, ...e }: Entry): Raw => { const t = store().tasks.find((x) => x.id === task); return { ...e, task: t?.title ?? null, inquiry: !!t?.inquiry }; };
const entriesOf = (contact: string | null): Entry[] => store().entries.filter((e) => (contact === null || e.contact === contact) && !e.gone).sort((a, b) => b.day.localeCompare(a.day));
function totals(contact: string | null): Raw {
  const since = (day: string) => { const es = entriesOf(contact).filter((e) => e.day >= day); return { records: es.length, people: es.reduce((n, e) => n + (e.people ?? 0), 0) }; };
  return { month: since(sampleDay(-29)), year: since(`${sampleDay(0).slice(0, 4)}-01-01`) };
}
const lists = (contact: string): Raw => ({ done: doneOf(contact), moreDone: 0, moreEntries: 0, totals: totals(contact) });
const taskOut = (t: Task): Raw => ({ id: t.id, title: t.title, details: t.details, due: t.due, fromWcf: t.fromWcf, since: t.since });
const line = (contact: string): string => `${nameOf(contact)} (volunteer)`;

// ── the volunteer (WCF_MemberOutreach) ───────────────────────────────────────

export function sampleMine(contact: string): Raw {
  const v = recordOf(contact);
  if (!v?.active) throw no(403, "not_named");
  const out: Raw = { contactId: contact, agreedVersion: v.agreedOn ? VOLUNTEER_TERMS.version : null, agreed: v.agreedOn !== null };
  if (!v.agreedOn) return out;
  const shown = (t: Task): Raw => {
    const q = inquiryOf(t);
    return { ...taskOut(t), inquiry: q && { reason: q.reason, name: q.name, phone: q.phone, email: q.email, noCall: false, noEmail: false, message: q.message, on: q.on } };
  };
  return { ...out, tasks: openTasks(contact).map(shown), entries: entriesOf(contact).map(entryOut), ...lists(contact) };
}
const openTask = (contact: string, ref: string): Task => { const t = openTasks(contact).find((x) => x.id === ref); if (!t) throw no(409, "task_gone"); return t; };
function own(contact: string, ref: string): Entry {
  const e = entriesOf(contact).find((x) => x.id === ref);
  if (!e) throw no(404, "not_found");
  if (e.handledOn) throw no(409, "handled");
  return e;
}
const after = (contact: string, words = ""): Raw => ({ ...sampleMine(contact), support: watched(words) });
function mayWrite(contact: string): void {
  const v = recordOf(contact);
  if (!v?.active) throw no(403, "not_named");
  if (!v.agreedOn) throw no(409, "agree_first");
}
const addTask = (contact: string, t: Partial<Task> & { title: string }): void => {
  store().tasks.push({ id: id("task"), contact, details: null, due: null, fromWcf: false, inquiry: null, since: sampleDay(0), doneOn: null, note: null, gone: false, ...t });
};
export const sampleVolunteer = {
  agree(contact: string): Raw {
    const v = recordOf(contact);
    if (!v?.active) throw no(403, "not_named");
    v.agreedOn ??= sampleDay(0);
    return after(contact);
  },
  save(contact: string, ref: string | null, e: OutreachInput, w: OutreachWith): Raw {
    mayWrite(contact);
    const words = `${e.who} ${e.notes ?? ""}`;
    if (ref) { Object.assign(own(contact, ref), e); return after(contact, words); }
    const t = w.task ? openTask(contact, w.task) : null;
    store().entries.push({ ...e, id: id("entry"), contact, task: t?.id ?? null, since: sampleDay(0), handledOn: null, handledBy: null, gone: false });
    if (t && w.finish) t.doneOn = sampleDay(0);
    if (w.next) addTask(contact, { title: `Go back to ${e.who}`.slice(0, 120), due: w.next });
    if (t?.inquiry) mockInquiryNote(t.inquiry, line(contact), `Reached out on ${e.day}.${e.notes ? ` ${e.notes}` : ""}${w.finish ? " They are done with it." : ""}`);
    return after(contact, words);
  },
  remove(contact: string, ref: string): Raw { mayWrite(contact); own(contact, ref).gone = true; return after(contact); },
  task(contact: string, t: TaskInput): Raw { mayWrite(contact); addTask(contact, t); return after(contact, `${t.title} ${t.details ?? ""}`); },
  done(contact: string, ref: string, done: boolean, note: string | null): Raw {
    mayWrite(contact);
    if (done) {
      const t = openTask(contact, ref);
      Object.assign(t, { doneOn: sampleDay(0), note });
      if (t.inquiry) mockInquiryNote(t.inquiry, line(contact), `Marked it done${note ? `: ${note}` : ""}`);
      return after(contact, note ?? "");
    }
    const t = store().tasks.find((x) => x.id === ref && x.contact === contact && x.doneOn && !x.gone && !x.inquiry);
    if (!t) throw no(409, "task_gone");
    Object.assign(t, { doneOn: null, note: null });
    return after(contact);
  },
  drop(contact: string, ref: string): Raw {
    mayWrite(contact);
    const t = openTask(contact, ref);
    if (t.fromWcf) throw no(409, "from_wcf");
    t.gone = true;
    return after(contact);
  },
  back(contact: string, ref: string, note: string | null): Raw {
    mayWrite(contact);
    const t = openTask(contact, ref);
    if (!t.inquiry) throw no(400, "bad_request");
    Object.assign(t, { gone: true, note });
    mockInquiryNote(t.inquiry, line(contact), `Gave it back to WCF${note ? `: ${note}` : ""}`);
    return after(contact, note ?? "");
  },
};

// ── staff (WCF_AppOutreachVolunteers) ────────────────────────────────────────

const byName = (a: Named, b: Named) => Number(b.active) - Number(a.active) || nameOf(a.contact).localeCompare(nameOf(b.contact));
const asksOf = (): Entry[] => entriesOf(null).filter((e) => e.wants && !e.handledOn).sort((a, b) => a.since.localeCompare(b.since));
export function sampleStaffList(): Raw {
  const today = sampleDay(0);
  return {
    people: [...store().named].sort(byName).map((v) => {
      const open = openTasks(v.contact), es = entriesOf(v.contact);
      return {
        personId: v.contact, name: nameOf(v.contact), active: v.active, since: v.since, endedOn: v.endedOn, own: false, open: open.length, late: open.filter((t) => t.due && t.due < today).length,
        inquiries: open.filter((t) => t.inquiry).length, records: es.filter((e) => e.day >= dayFrom(today, -29)).length, last: es[0]?.day ?? null,
      };
    }),
    asks: asksOf().map((e) => ({ ...entryOut(e), personId: e.contact, name: nameOf(e.contact), own: false, since: e.since })), moreAsks: 0, totals: totals(null),
  };
}
export function sampleOne(contact: string): Raw {
  if (contact !== RILEY && !names.of(contact)) throw no(404, "not_found");
  const v = recordOf(contact), shown = (t: Task): Raw => { const q = inquiryOf(t); return { ...taskOut(t), inquiry: t.inquiry && { name: q?.name ?? null, reason: q?.reason ?? null } }; };
  return {
    personId: contact, name: nameOf(contact), email: `${nameOf(contact).split(" ")[0].toLowerCase()}@example.org`, named: v && { active: v.active, since: v.since, endedOn: v.endedOn },
    agreedVersion: v?.agreedOn ? VOLUNTEER_TERMS.version : null, agreedOn: v?.agreedOn ?? null,
    tasks: v ? openTasks(contact).map(shown) : [], entries: entriesOf(contact).map((e) => ({ ...entryOut(e), handledBy: e.handledBy })), ...lists(contact),
  };
}
const holding = (outreach: string): Task | null => store().tasks.find((t) => t.inquiry === outreach && !t.doneOn && !t.gone && sampleNamed(t.contact)) ?? null;
/** The name of whoever has each follow-up, for the staff lists (WCF_AppApi.withVolunteer). */
export const sampleHolder = (outreach: string): string | null => { const t = holding(outreach); return t && nameOf(t.contact); };
withVolunteer.of = sampleHolder;
export function sampleHand(outreach: string): Raw {
  const q = mockInquiry(outreach), t = holding(outreach);
  if (!q) throw no(404, "not_found");
  const stays = !q.open || !canHand(q.reason) || q.program;
  return {
    id: outreach, stays, message: stays ? null : q.message, volunteers: stays ? [] : [...store().named].filter((v) => v.active && v.contact !== q.personId).sort(byName).map((v) => ({ personId: v.contact, name: nameOf(v.contact) })),
    holder: t && { task: t.id, personId: t.contact, name: nameOf(t.contact), since: t.since, due: t.due },
  };
}
const TITLES: Record<string, string> = { "Website Inquiry": "Answer a website inquiry", "Partnership Inquiry": "Answer a partner inquiry", "Volunteer Application": "Welcome someone who offered to volunteer" };
export const sampleStaff = {
  add(contact: string): Raw {
    sampleOne(contact);
    const v = recordOf(contact);
    if (v) { if (!v.active) Object.assign(v, { active: true, since: sampleDay(0), endedOn: null }); } else store().named.push({ contact, active: true, since: sampleDay(0), endedOn: null, agreedOn: null });
    return sampleOne(contact);
  },
  end(contact: string): Raw {
    const v = recordOf(contact);
    if (v?.active) {
      for (const t of openTasks(contact)) if (t.inquiry) { t.gone = true; mockInquiryNote(t.inquiry, ME, `Taken back from ${nameOf(contact)}, who is no longer an outreach volunteer`); }
      Object.assign(v, { active: false, endedOn: sampleDay(0) });
    }
    return sampleOne(contact);
  },
  task(contact: string, t: TaskInput): Raw {
    if (!sampleNamed(contact)) throw no(409, "not_named");
    addTask(contact, { ...t, fromWcf: true });
    return sampleOne(contact);
  },
  hand(outreach: string, contact: string, details: string | null, due: string | null): Raw {
    const now = sampleHand(outreach);
    if (now.holder) throw no(409, "with_volunteer");
    if (now.stays) throw no(409, "stays");
    if (!sampleNamed(contact)) throw no(409, "not_named");
    addTask(contact, { title: TITLES[mockInquiry(outreach)!.reason], details, due, fromWcf: true, inquiry: outreach });
    mockInquiryNote(outreach, ME, `Handed to ${nameOf(contact)}, outreach volunteer`);
    return sampleHand(outreach);
  },
  takeback(ref: string): Raw {
    const t = store().tasks.find((x) => x.id === ref);
    if (!t) throw no(404, "not_found");
    if (!t.fromWcf || t.doneOn || t.gone) throw no(409, "task_gone");
    t.gone = true;
    if (t.inquiry) mockInquiryNote(t.inquiry, ME, `Taken back from ${nameOf(t.contact)}`);
    return sampleOne(t.contact);
  },
  handled(ref: string): Raw {
    const e = store().entries.find((x) => x.id === ref && x.wants && !x.gone);
    if (!e) throw no(404, "not_found");
    if (!e.handledOn) Object.assign(e, { handledOn: sampleDay(0), handledBy: ME });
    return sampleOne(e.contact);
  },
};
/** What waits on staff (worker/todo.ts), as WCF_AppOutreachVolunteers.waiting answers. */
export const sampleOutreachWaiting = (): Raw[] => asksOf().map((e) => ({ id: e.id, personId: e.contact, who: nameOf(e.contact), since: e.since }));
