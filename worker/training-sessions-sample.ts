// Made-up one-on-one sessions for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with. The handler's page and
// the trainers' page share them, so an ask made on one side shows on the other. Nobody here is real, and the advice is invented.

import { sampleDay } from "./member-events";
import { isSampleSupporter } from "./member-me";
import { SalesforceError } from "./salesforce";
import { fromEtInput } from "../src/lib/format";
import { sessionOver } from "../src/lib/training-sessions";

interface Row {
  id: string; personId: string; person: string; dogId: string; dog: string; status: "Asked" | "Scheduled" | "Done" | "Cancelled"; topics: string[]; ask: string | null; days: string[]; times: string[];
  newTime: boolean; askedOn: string; trainerId: string | null; trainer: string | null; startsAt: string | null; minutes: number | null; link: string | null; offBy: "Handler" | "WCF" | null;
  rough: string | null; workedOn: string | null; howItWent: string | null; practiceNext: string | null; watchFor: string | null; sharedOn: string | null; seenOn: string | null;
}
const TOPICS = ["Focus and name", "Sit", "Down", "Stand", "Stay or wait", "Recall", "Heel", "Loose-leash walking", "Place", "Settle", "Leave it", "Out or drop", "Under", "Crate", "Public places", "Handling and grooming", "Service tasks", "Other"];
const TRAINERS = [{ id: "005SAMPLE0000001", name: "Sample Staff", me: true }, { id: "005SAMPLE0000002", name: "Sample Trainer", me: false }];
const LINK = "https://us06web.zoom.us/j/00000000000";
const HANDLER = "003SAMPLE0000001", DOG = { id: "a0XSAMPLE0000101", name: "Ranger" };

const at = (days: number, time: string): string => fromEtInput(`${sampleDay(days)}T${time}`)!.replace(".000Z", "Z");
const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
const blank = { newTime: false, trainerId: null, trainer: null, startsAt: null, minutes: null, link: null, offBy: null, rough: null, workedOn: null, howItWent: null, practiceNext: null, watchFor: null, sharedOn: null, seenOn: null };
let rows: Row[] | null = null;
const store = (): Row[] => (rows ??= [
  { ...blank, id: "a0XSAMPLE0009001", personId: HANDLER, person: "Jordan Reyes", dogId: DOG.id, dog: DOG.name, status: "Done", topics: ["Heel", "Public places"], ask: "Ranger pulls ahead when we walk into a busy store.", days: ["Mon", "Wed"], times: ["Evening"],
    askedOn: at(-16, "10:12"), trainerId: TRAINERS[1].id, trainer: TRAINERS[1].name, startsAt: at(-8, "18:00"), minutes: 30, rough: "forges at the door, fine once inside. treat pouch on wrong side. handler tight on leash",
    workedOn: "Walking in through a doorway at heel, first at home and then at the garage door.", howItWent: "Ranger settled by the fourth try. The pull starts at the door, before you are inside.",
    practiceNext: "Stop two steps before every door and wait for Ranger to look at you.\nFive doorways a day, at home first.\nKeep treats on your left side.", watchFor: "Ranger looks at the floor before pulling. That is your moment to stop and ask for focus.", sharedOn: at(-7, "09:30") },
  { ...blank, id: "a0XSAMPLE0009002", personId: HANDLER, person: "Jordan Reyes", dogId: DOG.id, dog: DOG.name, status: "Scheduled", topics: ["Settle"], ask: "Can't settle under the table at a cafe.", days: [], times: ["Evening"],
    askedOn: at(-3, "19:40"), trainerId: TRAINERS[0].id, trainer: TRAINERS[0].name, startsAt: at(2, "18:30"), minutes: 30, link: LINK },
  { ...blank, id: "a0XSAMPLE0009003", personId: "003SAMPLE0000002", person: "Dana Whitfield", dogId: "a0XSAMPLE0000201", dog: "Juniper", status: "Asked", topics: ["Recall", "Leave it"], ask: "Juniper won't come back at the park once there are other dogs around.", days: ["Tue", "Thu"], times: ["Morning", "Afternoon"], askedOn: at(-2, "08:20") },
  { ...blank, id: "a0XSAMPLE0009004", personId: "003SAMPLE0000005", person: "Tom Okafor", dogId: "a0XSAMPLE0000202", dog: "Atlas", status: "Asked", newTime: true, topics: ["Service tasks"], ask: null, days: ["Sat"], times: [], askedOn: at(-6, "14:05"), trainerId: TRAINERS[1].id, trainer: TRAINERS[1].name },
  { ...blank, id: "a0XSAMPLE0009005", personId: "003SAMPLE0000003", person: "Marcus Bell", dogId: "a0XSAMPLE0000203", dog: "Scout", status: "Scheduled", topics: ["Crate"], ask: "Barks in the crate at night.", days: [], times: [],
    askedOn: at(-9, "11:00"), trainerId: TRAINERS[0].id, trainer: TRAINERS[0].name, startsAt: at(-1, "17:00"), minutes: 20, link: LINK, rough: "crate is by the window. street noise. try moving it" },
]);
const gone = () => new SalesforceError("not_found", "not found");

// ── the handler's page ───────────────────────────────────────────────────────

export function sampleMine(contactId: string): Record<string, unknown> {
  if (isSampleSupporter(contactId) || contactId !== HANDLER) return { contactId, dogs: [], topics: TOPICS, sessions: [] };
  return {
    contactId, dogs: [DOG], topics: TOPICS,
    sessions: store().filter((s) => s.personId === contactId && s.offBy !== "Handler").sort((a, b) => b.askedOn.localeCompare(a.askedOn)).map((s) => ({ ...s, rough: undefined, trainer: undefined, trainerId: undefined, seen: s.seenOn !== null })),
  };
}
export function sampleStep(contactId: string, step: string, body: Record<string, unknown>, no: (code: string) => Error): Record<string, unknown> {
  const mine = store().filter((s) => s.personId === contactId);
  if (step === "ask") {
    if (contactId !== HANDLER || body.dog !== DOG.id) throw no("not_your_dog");
    if (mine.some((s) => s.dogId === body.dog && (s.status === "Asked" || (s.status === "Scheduled" && !sessionOver(s))))) throw no("already_asked");
    store().push({ ...blank, id: `a0XSAMPLE${String(9100 + store().length).padStart(7, "0")}`, personId: contactId, person: "Jordan Reyes", dogId: DOG.id, dog: DOG.name, status: "Asked",
      topics: body.topics as string[], ask: body.ask as string | null, days: body.days as string[], times: body.times as string[], askedOn: nowIso() });
    return sampleMine(contactId);
  }
  const s = mine.find((x) => x.id === body.session);
  if (!s) throw gone();
  if (step === "seen") { s.seenOn ??= nowIso(); return sampleMine(contactId); }
  const ahead = s.status === "Scheduled" && Date.parse(s.startsAt!) > Date.now();
  if (!ahead && !(step === "cancel" && s.status === "Asked")) throw no("too_late");
  if (step === "time") Object.assign(s, { status: "Asked", newTime: true, startsAt: null, link: null, days: body.days, times: body.times });
  else Object.assign(s, { status: "Cancelled", offBy: "Handler", link: null });
  return sampleMine(contactId);
}

// ── the trainers' page ───────────────────────────────────────────────────────

export const sampleList = (): unknown => ({ sessions: store().filter((s) => s.status !== "Cancelled"), trainers: TRAINERS });
const revOf = (s: Row) => {
  const all = JSON.stringify([s.status, s.newTime, s.trainerId, s.startsAt, s.minutes, s.link, s.rough, s.workedOn, s.howItWent, s.practiceNext, s.watchFor]);
  let h = 7;
  for (const ch of all) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h.toString(16).padStart(8, "0").repeat(4);
};
export function sampleOne(id: string): Record<string, unknown> {
  const s = store().find((x) => x.id === id);
  if (!s) throw gone();
  return { ...s, rev: revOf(s), earlier: store().filter((x) => x.dogId === s.dogId && x.personId === s.personId && x.status === "Done" && x.id !== id) };
}
export function sampleSave(id: string, step: "schedule" | "notes" | "cancel", body: Record<string, unknown>, no: (code: string) => Error): Record<string, unknown> {
  const s = store().find((x) => x.id === id);
  if (!s) throw gone();
  if (body.rev !== revOf(s)) throw no("changed");
  if (step === "schedule") {
    if (Date.parse(String(body.startsAt)) <= Date.now()) throw no("bad_time");
    const t = TRAINERS.find((x) => x.id === body.trainer);
    if (!t) throw no("bad_trainer");
    Object.assign(s, { status: "Scheduled", newTime: false, startsAt: body.startsAt, minutes: body.minutes, link: body.link, trainerId: t.id, trainer: t.name });
  } else if (step === "cancel") Object.assign(s, { status: "Cancelled", offBy: "WCF", link: null });
  else {
    if (body.share && Date.parse(s.startsAt!) > Date.now()) throw no("not_yet");
    Object.assign(s, { rough: body.rough, workedOn: body.workedOn, howItWent: body.howItWent, practiceNext: body.practiceNext, watchFor: body.watchFor });
    if (body.share) Object.assign(s, { status: "Done", link: null, sharedOn: nowIso(), seenOn: null });
  }
  return { ...sampleOne(id), email: "sample.handler@example.org" };
}
