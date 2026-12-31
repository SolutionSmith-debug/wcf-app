// Made-up social messages for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with (WCF_AppSocial).
// Nobody here is real, and "sample watch phrase" stands for the words WCF watches for.

import { SOCIAL_TOPICS, type SocialOutcome, type SocialPlatform, type SocialStep, type SocialTopic, type SocialWay } from "../src/lib/social";
import type { TrackKey } from "../src/lib/tracks";
import { SalesforceError } from "./salesforce";

type Raw = Record<string, unknown>;
interface Said { id: string; way: SocialWay; text: string | null; files: number; at: string; state: "sent" | "sending" | "failed" | "gone"; by: string | null }
interface Chat {
  id: string; platform: SocialPlatform; name: string | null; topic: SocialTopic | null; step: SocialStep; waits: string | null; urgentOn: string | null; clearedOn: string | null; clearedBy: string | null;
  closedOn: string | null; closedBy: string | null; outcome: SocialOutcome | null; stopped: boolean; source: string | null; reachBy: string | null; reachOkOn: string | null; person: string | null; personId: string | null; said: Said[];
}
const ME = "Sample Staff", HOUR = 3_600_000;
let chats: Chat[] | null = null, made = 9700, words = 980_000;
const id = (n: number) => `a0XSAMPLE${String(n).padStart(7, "0")}`;
/** Chats are numbered on their own, so their addresses stay the same (scripts/a11y.mjs opens some). */
const nextChat = () => id(++made), nextId = () => id(++words);
const ago = (h: number) => new Date(Date.now() - h * HOUR).toISOString();
const etDay = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const PEOPLE: Record<string, string> = { "003SAMPLE0000001": "Jordan Reyes", "003SAMPLE0000003": "Marcus Bell", "003SAMPLE0000005": "Tom Okafor" };
/** The next weekday, as WCF_Social.dueAfter. */
function dueAfter(iso: string): string {
  const d = new Date(`${etDay(Date.parse(iso))}T12:00:00Z`);
  do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

function build(): Chat[] {
  const said = (way: SocialWay, h: number, text: string | null, more: Partial<Said> = {}): Said => ({ id: nextId(), way, text, files: 0, at: ago(h), state: "sent", by: null, ...more });
  const chat = (platform: SocialPlatform, name: string | null, topic: SocialTopic | null, waits: number | null, messages: Said[], more: Partial<Chat> = {}): Chat => ({
    id: nextChat(), platform, name, topic, step: "done", waits: waits === null ? null : ago(waits), urgentOn: null, clearedOn: null, clearedBy: null, closedOn: null, closedBy: null, outcome: null, stopped: false,
    source: null, reachBy: null, reachOkOn: null, person: null, personId: null, said: messages, ...more,
  });
  const hello = "Thank you for contacting Warriors Choice Foundation®. This is an automated assistant. Please select how we can assist.";
  return [
    chat("facebook", "Jamie Sample", "partner", 98, [
      said("in", 98.2, "Hi, our hardware store would like to help with an event this spring"), said("auto", 98.2, hello), said("in", 98.1, "Donate or partner"), said("auto", 98.1, "Thank you for supporting our mission. Which one fits?"),
      said("in", 98, "Sponsor or partner"), said("auto", 98, "Thank you for thinking of us. Would you like someone at WCF to follow up with you?"), said("in", 98, "Contact me"), said("in", 98, "jamie@example.com"), said("in", 98, "Yes"), said("auto", 98, "Thank you. Your inquiry has been received."),
    ], { reachBy: "jamie@example.com", reachOkOn: ago(98), source: "Ad: Spring events (sample)" }),
    chat("instagram", "@sample_helper", "volunteer", 3, [
      said("in", 3.1, "hello"), said("auto", 3.1, hello), said("in", 3, "Do you need drivers on weekends? You can read about me at www.example.com/helper"), said("auto", 3, "Thank you. Your inquiry has been received."),
    ]),
    chat("facebook", "Robin Testcase", "dog", 20, [
      said("in", 20.1, "Service dogs"), said("auto", 20.1, "Everyone starts with our free seven-week resiliency program."), said("in", 20, "I finished the class last spring. What do I do next?"), said("in", 19.9, null, { files: 2 }),
      said("auto", 19.9, "Please don't send photos, files or medical records here."),
    ], { person: PEOPLE["003SAMPLE0000003"], personId: "003SAMPLE0000003" }),
    chat("facebook", "Casey Placeholder", "resiliency", 30, [said("in", 30.1, "Resiliency"), said("auto", 30.1, "Our resiliency program is free and takes seven weeks."), said("in", 30, "When does the next one start?"), said("auto", 30, "Thank you. Your inquiry has been received.")]),
    chat("instagram", "@sample_question", null, 1, [said("in", 1, "Can someone tell me who to talk to about a speaker for our school?"), said("auto", 1, hello)], { step: "menu" }),
    chat("linkedin", "Taylor Madeup", "grants", 27, [said("in", 27, "I manage giving at a made-up family fund. Who handles your grant applications?")]),
    chat("facebook", "Sam Invented", "general", 2, [said("in", 2, "I had a hard week. This has a sample watch phrase in it."), said("auto", 2, "It sounds like things may be hard right now, and you don't have to wait to talk to someone.")], { step: "person", urgentOn: ago(2) }),
    chat("facebook", "Morgan Example", "event", null, [
      said("in", 52, "Is the pantry day open to families?"), said("auto", 52, "Thank you. Your inquiry has been received."), said("staff", 46, "Yes, families are welcome. It runs from 9 to noon.", { by: "Sample Coordinator" }), said("in", 45.5, "Thank you!"),
    ], { step: "person" }),
    chat("instagram", "@sample_supporter", "donate", null, [said("in", 6, "Donate"), said("auto", 6, "Thank you for supporting our mission. You can give on our donation page.")], { step: "offer" }),
    chat("facebook", "Alex Fictional", "volunteer", null, [said("in", 190, "How do I sign up?"), said("staff", 180, "Here is the form: warriorschoice.org/volunteer", { by: ME })], { step: "person", closedOn: ago(180), closedBy: ME, outcome: "form" }),
    chat("linkedin", "Jordan Pretend", "partner", null, [said("in", 260, "Can we talk about a company volunteer day?"), said("staff", 250, "Happy to. I sent you an email.", { by: "Sample Coordinator" })], { step: "person", closedOn: ago(240), closedBy: "Sample Coordinator", outcome: "passed" }),
  ];
}
const store = (): Chat[] => (chats ??= build());
const waits = (x: Chat) => x.closedOn === null && x.waits !== null && x.waits <= new Date().toISOString();
const urgent = (x: Chat) => x.urgentOn !== null && x.clearedOn === null;
const lastIn = (x: Chat) => x.said.filter((m) => m.way === "in").at(-1)?.at ?? null;
/** On a track (DEV_MOCK_TRACK): its own topics, and never one that needs a safety responder. */
const sees = (track: TrackKey | null, x: Chat) => (urgent(x) ? !track : !track || SOCIAL_TOPICS.find((t) => t.key === x.topic)?.track === track);

function row(x: Chat): Raw {
  const since = urgent(x) ? x.urgentOn : waits(x) ? x.waits : null;
  return { id: x.id, platform: x.platform, name: x.name, topic: x.topic, urgent: urgent(x), since, due: since && (urgent(x) ? etDay(Date.parse(since)) : dueAfter(since)), lastIn: lastIn(x), closedOn: x.closedOn, outcome: x.outcome, person: x.person, personId: x.personId };
}
const whole = (x: Chat): Raw => ({
  ...row(x), messages: x.said, older: false, step: x.step, stopped: x.stopped, source: x.source, reachBy: x.reachBy, reachOkOn: x.reachOkOn, closedBy: x.closedBy, clearedOn: x.clearedOn, clearedBy: x.clearedBy, safety: true,
  same: x.reachBy?.includes("@") && !x.personId ? [{ id: "003SAMPLE0000005", name: PEOPLE["003SAMPLE0000005"] }] : [],
});
const no = (code: string) => new SalesforceError("upstream", "salesforce 409", code);

function numbers(): Raw {
  const monday = new Date(`${etDay(Date.now())}T12:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const weeks = [[9, 4, 1], [14, 6, 0], [11, 9, 2], [22, 12, 1], [17, 10, 3], [13, 8, 1], [19, 15, 2], [8, 5, 1]].map(([facebook, instagram, linkedin], i) => {
    const d = new Date(monday), came = facebook + instagram, needed = Math.round((came + linkedin) * 0.4), last = i === 7;
    d.setUTCDate(d.getUTCDate() - 7 * (7 - i));
    const waiting = last ? 3 : 0, overdue = last ? 1 : 0, late = i % 3;
    return { week: d.toISOString().slice(0, 10), facebook, instagram, linkedin, auto: came - (i % 2), fast: came - (i % 2) - (i === 3 ? 2 : 0), needed, onTime: Math.max(0, needed - waiting - overdue - late), late, waiting, overdue, failed: i === 3 ? 2 : 0 };
  });
  return { weeks, topics: { partner: 9, volunteer: 14, dog: 11, resiliency: 13, event: 5, donate: 3, grants: 2, general: 6, none: 1 }, today: etDay(Date.now()) };
}

export function sampleSocial(track: TrackKey | null, route: string, b: Raw): unknown {
  if (track === "facilitator") throw new SalesforceError("forbidden", "no access", "forbidden");
  const all = store();
  if (route === "numbers") {
    if (track) throw new SalesforceError("forbidden", "no access", "forbidden");
    return numbers();
  }
  if (route === "list") {
    const mine = all.filter((x) => sees(track, x)), key = (x: Chat) => `${urgent(x) ? 0 : 1}${x.waits ?? ""}`;
    const items = b.show === "closed" ? mine.filter((x) => x.closedOn).sort((p, q) => q.closedOn!.localeCompare(p.closedOn!))
      : b.show === "open" ? mine.filter((x) => !x.closedOn).sort((p, q) => (lastIn(q) ?? "").localeCompare(lastIn(p) ?? "")) : mine.filter((x) => waits(x) || urgent(x)).sort((p, q) => key(p).localeCompare(key(q)));
    return { show: b.show, items: items.map(row), more: false, leads: !track, held: 0 };
  }
  const now = new Date().toISOString(), on = (d: unknown) => (d === etDay(Date.now()) ? now : `${String(d)}T17:00:00.000Z`);
  if (route === "add") {
    const at = on(b.on), x: Chat = {
      id: nextChat(), platform: "linkedin", name: String(b.name), topic: b.topic as SocialTopic, step: "person", waits: at, urgentOn: null, clearedOn: null, clearedBy: null, closedOn: null, closedBy: null, outcome: null, stopped: false,
      source: null, reachBy: null, reachOkOn: null, person: null, personId: null, said: [{ id: nextId(), way: "in", text: String(b.text), files: 0, at, state: "sent", by: null }],
    };
    all.push(x);
    return { id: x.id, chat: sees(track, x) ? whole(x) : null };
  }
  const x = all.find((i) => i.id === b.id && sees(track, i));
  if (!x) throw new SalesforceError("not_found", "not found");
  const answered = () => { x.waits = null; x.step = "person"; };
  const reopen = () => { x.closedOn = x.closedBy = x.outcome = null; };
  if (route === "chat") return whole(x);
  if (route === "answer" || route === "log") {
    const theirs = route === "log" && b.way === "in";
    if (x.closedOn && !theirs) throw no("closed");
    x.said.push({ id: nextId(), way: theirs ? "in" : "staff", text: String(b.text), files: 0, at: route === "log" ? on(b.on) : now, state: "sent", by: theirs ? null : ME });
    if (theirs) { reopen(); x.waits ??= on(b.on); } else answered();
  } else if (route === "topic") {
    if (x.topic !== b.was) throw no("changed");
    x.topic = b.topic as SocialTopic;
  } else if (route === "link") {
    x.personId = b.person as string | null;
    x.person = x.personId && (PEOPLE[x.personId] ?? "Sample Person");
  } else if (route === "close") {
    if (urgent(x)) throw no("urgent_first");
    if (x.closedOn) throw no("changed");
    answered();
    Object.assign(x, { closedOn: now, closedBy: ME, outcome: b.outcome });
  } else if (route === "again") {
    if (!x.closedOn) throw no("changed");
    reopen();
    x.waits = now;
  } else if (route === "clear") {
    if (!urgent(x)) throw no("changed");
    Object.assign(x, { clearedOn: now, clearedBy: ME });
  } else throw new SalesforceError("not_found", "not found");
  return { id: x.id, chat: sees(track, x) ? whole(x) : null };
}

/** What waits, for Everything waiting (worker/todo.ts): never a name or a word. */
export const sampleSocialWaiting = (track: TrackKey | null): Raw[] => store().filter((x) => sees(track, x) && (waits(x) || urgent(x))).map((x) => {
  const r = row(x);
  return { id: x.id, platform: x.platform, topic: x.topic, urgent: r.urgent, since: etDay(Date.parse(String(r.since))), due: r.due };
});
