// My work: everything waiting on the signed-in staff member (Seth, Dec 23 2026), grouped by track on the page.
//
//   GET /api/todo        follow-ups, the lists in Salesforce, dog records due and app accounts to approve
//   GET /api/todo/shop   the website shop's orders to print or ship, on their own so a slow website never holds up the rest
//
// Every list keeps its own rule for who gets it: Salesforce calls run AS THE SIGNED-IN STAFF USER, a list they may not work
// in is left out (not an error), and one that breaks is named in "failed" while the rest still shows. High-risk follow-ups
// reach responders only (WCF_AppSafety). Answers are re-shaped field by field, and labels and links are the app's own.
// Never a score, a note, a request's or board item's wording, a post's words or an amount. Read only: nothing is logged.
// Staff members' AI agents never get this list: worker/agent-tools.ts reads follow-ups only.

import { THANKS_KIND_TEXT } from "../src/lib/giving";
import { Hono } from "hono";
import { dayOfMoment, isMoment, momentText } from "../src/lib/booking";
import { WAITING_FOR, nightName, recordHref, recordsHref, type WaitingFor } from "../src/lib/class-records";
import { cardLabel } from "../src/lib/cards";
import { INVOICE_WAITS, invoiceHref, type InvoiceWait } from "../src/lib/invoices";
import { weekList } from "../src/lib/class-plan";
import { eventOf } from "../src/lib/leaderboard";
import { sampleBoardMeetingsWaiting } from "./board-meetings-sample";
import { nextHeld, repeatText } from "../src/lib/schedule";
import { isPlace, placeName, regHref } from "../src/lib/registrations";
import { isSocialPlatform, isSocialTopic, platformLabel, socialHref, topicLabel } from "../src/lib/social";
import { GROUP_LABEL, isTo } from "../src/lib/team-chat";
import { TODO_AREAS, byUrgency, type TodoArea, type TodoData, type TodoItem, type TodoShop, type TodoTrack } from "../src/lib/todo";
import { useMock } from "./data";
import { handleSfError, isSfId, requireSession, sfAnswer, source, type C } from "./guard";
import { staffDue } from "./handler-staff";
import { mockK9 } from "./mock";
import { mockMyTrack, myTrack, trackNow } from "./my-track";
import { countToCall } from "./member-store";
import { ChatPeople } from "./team-chat-people";
import { SalesforceError, apex } from "./salesforce";
import { shopConfigured } from "./shop";
import { openOrders } from "./store";
import { sampleWaiting as sampleBookingsWaiting } from "./booking-sample";
import { SchedulePeople, scheduleKey } from "./schedule-people";
import { meetingTimes } from "./schedule-read";
import { sampleAskedTo } from "./schedule-sample";
import { sampleRecordsWaiting } from "./class-records-sample";
import { sampleCardsWaiting } from "./cards-sample";
import { sampleFeedbackWaiting } from "./feedback-sample";
import { sampleInvoicesWaiting } from "./invoices-sample";
import { sampleOutreachWaiting } from "./outreach-sample";
import { sampleRegistrationsWaiting } from "./registrations-sample";
import { sampleSocialWaiting } from "./social-sample";
import { sampleAsks } from "./team-chat-sample";
import type { TrackKey } from "../src/lib/tracks";
import type { Env, Vars, WorkItem } from "./types";

type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw => (x && typeof x === "object" && !Array.isArray(x) ? (x as Raw) : {});
const list = (x: unknown): Raw[] => (Array.isArray(x) ? x.filter((i) => i && typeof i === "object" && !Array.isArray(i)) : []);
const line = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const day = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
/** A day, or the Eastern day of a moment. */
const sinceDay = (x: unknown): string | null => day(x) ?? (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(x) && !Number.isNaN(Date.parse(x)) ? dayOfMoment(x) : null);
const count = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x > 0 ? Math.min(x, 100_000) : 0);
const some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const etDay = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const today = () => etDay(Date.now());

const MAX_ROWS = 200;
const REQUEST: Record<string, string> = {
  message: "Group message", claim: "Program or marketing claim", k9cost: "Service dog operating cost", export: "Personal-data export",
  merge: "Record merge", system: "System change",
};

/** What a row says: its area adds the rest. null = nothing worth showing. */
type Said = Partial<Omit<TodoItem, "area" | "id">> & { title: string };
type Ok = (x: unknown) => string | null;

const RECORD_NEEDS: Record<WaitingFor, string> = { late: "No record of this class yet", count: "Check who was there against attendance", review: "Attendance is checked: read the record and review it", back: "Your record was sent back for a fix" };

const MEETING_NEEDS: Record<string, string> = {
  zoom: "The Chair or the Secretary asked for Zoom to be set up, or given a new time",
  minutes: "Its minutes haven\u2019t gone to the board yet", corrections: "A board member asked for a correction to the minutes", file: "The minutes are approved: file the signed copy", outcomes: "The minutes are filed: record what the board decided",
};
const INVOICE_NEEDS: Record<InvoiceWait, string> = { check: "hold it against the class records", hold: "on hold", again: "something on it no longer agrees", pay: "it agrees, and no payment is recorded" };

/** The lists WCF_AppTodo answers for. */
const SAY: Partial<Record<TodoArea, (r: Raw, ok: Ok) => Said | null>> = {
  // Who asked, never what: that is on Team chat.
  asks: (r) => ({ title: `${line(r.who, 120) || "Someone"} asked`, detail: r.to === "person" ? "Asked you" : isTo(r.to) && r.to !== "person" ? `Asked ${GROUP_LABEL[r.to]}` : null }),
  // Who and when: never what they wrote.
  bookings: (r) => {
    const title = line(r.who, 160) || "Someone", kind = line(r.kind, 80) || "Booking";
    if (r.asked === true) return { title, detail: `${kind}: asked for a time` };
    return isMoment(r.startsAt) ? { title, detail: `${kind}, ${momentText(r.startsAt)}${r.over === true ? ": say how it went" : ""}` } : null;
  },
  // Its name and next time: who else comes is on the page.
  meetings: (r) => {
    const m = meetingTimes(r), next = m && nextHeld(m, today());
    return m && next ? { title: m.title, detail: `${momentText(next.startsAt)}${m.repeats === "none" ? "" : `. ${repeatText(m)}`}: say if you can come` } : null;
  },
  approvals: (r) => ({ title: REQUEST[line(r.kind, 20)] ?? "Request", detail: [line(r.ref, 40), line(r.who, 120) && `asked by ${line(r.who, 120)}`].filter(Boolean).join(" · ") }),
  approved: (r) => ({ title: REQUEST[line(r.kind, 20)] ?? "Request", detail: `${line(r.ref, 40)} · approved: carry it out, then mark it done`}),
  boardActions: (r, ok) => ({
    title: [line(r.packet, 40), line(r.ref, 40)].filter(Boolean).join(", item ") || "Board action", detail: "Approved by the board, and yours to finish", ...(ok(r.cycleId) ? cycle(ok(r.cycleId)) : { href: "/board/reviews#decisions" }),
  }),
  // Which meeting and what is left to do after it: never what was said or decided.
  boardMeetings: (r, ok) => {
    const id = ok(r.id), what = line(r.what, 20);
    return id && Object.hasOwn(MEETING_NEEDS, what) ? { title: line(r.title, 120) || "Board meeting", detail: MEETING_NEEDS[what], href: `/board/meeting/${id}${what === "zoom" ? "" : `?tab=${what === "outcomes" ? "votes" : "minutes"}`}` } : null;
  },
  boardNotes: (r, ok) => ({ title: line(r.packet, 40) || "Board review", detail: `${some(count(r.n), "question", "questions")} from directors`, n: count(r.n), ...cycle(ok(r.id)) }),
  formErrors: (r) => counted(r, "form answer that didn’t reach Salesforce", "form answers that didn’t reach Salesforce"),
  binders: (r) => ({ title: line(r.who, 160) || "Unknown person", detail: ["Certificate binder", line(r.cohort, 120)].filter(Boolean).join(" · ") }),
  // Flagged by WCF_ClassRules: nobody is moved until someone reviews it.
  missedSessions: (r) => ({
    title: line(r.who, 160) || "Unknown person",
    detail: [line(r.cohort, 120), missedWeeks(r.weeks) && `missed ${missedWeeks(r.weeks)}`, r.week1 === true && "Week 1 make-up not finished"].filter(Boolean).join(" · "),
  }),
  // Approved on the class's own page, beside attendance (POST /api/attendance/recording).
  recordings: (r, ok) => ({
    title: [line(r.cohort, 120) || "A class", count(r.week) && `week ${count(r.week)}`].filter(Boolean).join(", "), detail: "Watch it, then approve it so make-up links go out",
    ...(ok(r.cohortId) ? { href: `/resiliency?cohort=${encodeURIComponent(ok(r.cohortId)!)}` } : {}),
  }),
  weeklyChecks: (r) => ({ title: some(count(r.n), "week", "weeks"), detail: "Read the questions, then approve them", n: count(r.n) }),
  quizzes: (r) => ({ title: line(r.who, 160) || "Unknown person", detail: line(r.module, 160) || null }),
  classQuestions: (r) => counted(r, "question nobody has answered", "questions nobody has answered"),
  dogQuestions: (r) => counted(r, "question nobody has answered", "questions nobody has answered"),
  // Which class and what to do next: never what a record says.
  classRecords: (r, ok) => {
    const cohort = ok(r.cohortId), why = WAITING_FOR.find((w) => w === r.why), week = count(r.week), n = count(r.n);
    if (!cohort || !why || week < 1 || week > 7) return null;
    const night = { week, again: Math.min(count(r.again), 3) }, name = line(r.cohort, 120) || "A class";
    return why === "late" && n > 1
      ? { title: name, detail: `${n} classes have no record yet`, n, href: recordsHref(cohort) }
      : { title: `${name}, ${nightName(night).toLowerCase()}`, detail: RECORD_NEEDS[why], href: recordHref(cohort, night) };
  },
  uploads: (r) => counted(r, "upload nobody has looked at", "uploads nobody has looked at"),
  sessions: (r) => ({
    title: line(r.who, 160) || "A handler", detail: [line(r.dog, 80), r.todo === "notes" ? "Write the notes and share them" : "Asked for a session: set a time"].filter(Boolean).join(" · "),
    href: `/training/one-on-one/${encodeURIComponent(line(r.id, 18))}`,
  }),
  heats: (r, ok) => ({
    title: line(r.dog, 80) || "A dog", detail: `${line(r.who, 160) || "The handler"} ${r.changed === true ? "changed a heat they marked" : "marked the first signs of a heat"}`,
    ...(ok(r.dogId) ? { href: `/service-dog/dogs/${ok(r.dogId)}#heat` } : {}),
  }),
  // Nobody is emailed about a new application (Seth, Dec 31 2026). It waits here until someone moves its stage.
  dogReviews: (r, ok) => (ok(r.id) ? { title: line(r.who, 160) || "An applicant", detail: "Read the application, then move it to its next stage", href: `/service-dog/application/${ok(r.id)}` } : null),
  // Salesforce's own words for what it refused (WCF_MemberApplication), never an answer.
  paidApps: (r, ok) => ({
    title: line(r.who, 160) || "Someone", detail: `${r.paid === false ? "Pressed Send, but the application wouldn’t go in. No fee was taken" : "Paid the fee, but the application hasn’t saved"}${line(r.why, 255) ? `. Salesforce said: ${line(r.why, 255)}` : ""}`,
    ...(ok(r.personId) ? { href: `/person/${ok(r.personId)}` } : {}),
  }),
  posts: (r) => counted(r, "post or message waiting for a moderator", "posts or messages waiting for a moderator"),
  volunteerHours: (r) => ({
    title: line(r.event, 120) || "An event", detail: `${some(count(r.n), "volunteer", "volunteers")} checked in without hours`, n: count(r.n),
    href: `/check-in/${encodeURIComponent(line(r.id, 18))}`,
  }),
  hoursToApprove: (r) => ({ title: line(r.who, 160) || "A volunteer", detail: "Logged hours for work outside an event" }),
  leaderboard: (r) => ({ title: line(r.who, 60) || "A member", detail: `${eventOf(r.event)?.label ?? "Leaderboard"}: look at the proof, then approve it or send it back` }),
  // Whose record it is on, never whom they met or what they wrote.
  volunteerOutreach: (r, ok) => ({ title: line(r.who, 160) || "An outreach volunteer", detail: "Asked WCF to follow up on their outreach", ...(ok(r.personId) ? { href: `/volunteers/outreach/${ok(r.personId)}` } : {}) }),
  grants: (r) => ({ title: line(r.who, 160) || "A grant", detail: [line(r.what, 120), line(r.kind, 60)].filter((x, i, a) => x && (i === 0 || x.toLowerCase() !== a[0].toLowerCase())).join(" · ") || null }),
  recurring: (r) => ({ title: line(r.who, 160) || "Unknown donor", detail: r.kind === "failed" ? `Payment failed ${count(r.n) < 2 ? "once" : `${count(r.n)} times`}` : r.kind === "paused" ? "Paused" : "Lapsed" }),
  thanks: (r) => ({ title: line(r.who, 160) || "Unknown donor", detail: r.failed === true ? "The thank-you email didn’t go out" : (THANKS_KIND_TEXT as Record<string, string>)[line(r.kind, 40)] ?? "Thank-you" }),
  giftCheck: (r) => ({
    title: some(count(r.n), "payment", "payments"), detail: "Say whether each one was a gift", n: count(r.n),
  }),
  registrations: (r, ok) => (isPlace(r.place) && ok(r.id) ? {
    title: placeName(r.place), detail: `${r.kind === "corporate" ? "Corporate filing" : "Charity registration"}${r.why === "answer" ? ": filed, and the state hasn’t answered" : ""}`, href: regHref(ok(r.id)!),
  } : null),
  // How many, never a word of it or who sent it.
  feedback: (r) => {
    const n = count(r.n), bugs = Math.min(count(r.bugs), n);
    return n ? { title: some(n, "thing people sent", "things people sent"), detail: bugs ? `${bugs === n ? (n === 1 ? "It’s a bug report" : "All bug reports") : some(bugs, "is a bug report", "are bug reports")}` : null, n } : null;
  },
  // Where it came from and what it is about: never the name they go by there, or a word of it.
  social: (r, ok) => {
    const id = ok(r.id);
    if (!id || !isSocialPlatform(r.platform)) return null;
    const title = `Message on ${platformLabel(r.platform)}`, href = socialHref(id);
    return r.urgent === true ? { title: `${title}: someone may need help now`, detail: "Their words match the watch list", href, now: true } : { title, detail: topicLabel(isSocialTopic(r.topic) ? r.topic : null), href };
  },
  // Which card, never how much.
  cards: (r) => (/^\d{4}$/.test(line(r.end, 10)) ? {
    title: cardLabel(line(r.card, 60) || "A credit card", line(r.end, 4)), detail: r.why === "add" ? "The next statement should be out: add it" : "Pay the statement, then record it",
  } : null),
  // Which invoice and what to do next: never an amount, or who it is from.
  invoices: (r, ok) => {
    const id = ok(r.id), why = INVOICE_WAITS.find((w) => w === r.why), number = line(r.number, 40);
    return id && why && number ? { title: `Invoice ${number}`, detail: [line(r.cohort, 80), INVOICE_NEEDS[why]].filter(Boolean).join(": "), href: invoiceHref(id) } : null;
  },
};
const missedWeeks = (x: unknown): string => { const w = Array.isArray(x) ? x.filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 7) : []; return w.length ? weekList(w) : ""; };
const cycle = (id: string | null) => (id ? { href: `/board/cycle/${id}` } : {});
const counted = (r: Raw, one: string, many: string): Said | null => (count(r.n) ? { title: some(count(r.n), one, many), n: count(r.n) } : null);

function item(area: TodoArea, id: string, said: Said, since: string | null, due: string | null, now = today()): TodoItem {
  return {
    area, id, title: said.title, detail: said.detail || null, href: said.href ?? TODO_AREAS[area].href, since, due,
    late: said.late ?? (due !== null && due < now), n: Math.max(1, said.n ?? 1), ...(said.now ? { now: true } : {}),
  };
}

const idOf = (sample: boolean) => (x: unknown): string | null =>
  typeof x === "string" && (isSfId(x) || (sample && /^[A-Za-z0-9]{3}SAMPLE[0-9]{6,7}$/.test(x))) ? x : null;

/**
 * Salesforce answers for a login. Calls that are set and meetings to answer are one person's: this leaves out the ones for somebody else,
 * under this login or another. What members asked for is for everyone who may set it, and so is a call of somebody who has left.
 */
async function forMe(x: unknown, env: Env, me: string): Promise<unknown> {
  const o = obj(x), areas = obj(o.areas);
  if (!list(areas.bookings).length && !list(areas.meetings).length) return x;
  const key = await scheduleKey(me), people = await SchedulePeople.open(env);
  return { ...o, areas: {
    ...areas, ...(Array.isArray(areas.bookings) ? { bookings: list(areas.bookings).filter((r) => r.asked === true || r.host === key || !people.here(r.host)) } : {}),
    ...(Array.isArray(areas.meetings) ? { meetings: list(areas.meetings).filter((r) => r.key === key) } : {}),
  } };
}

/** WCF_AppTodo's answer: which areas are this person's to work in, their rows, their tracks, and what couldn't be read. */
export function cleanTodo(x: unknown, sample = false): Pick<TodoData, "tracks" | "areas" | "items" | "failed"> & { store: boolean } {
  const o = obj(x), areas = obj(o.areas), ok = idOf(sample), now = today();
  const known = (Object.keys(SAY) as TodoArea[]).filter((a) => Array.isArray(areas[a]));
  const tracks: TodoTrack[] = ["resiliency", "k9", "community", "fundraising"];
  return {
    tracks: Array.isArray(o.tracks) ? tracks.filter((t) => (o.tracks as unknown[]).includes(t)) : [],
    areas: known,
    items: known.flatMap((area) => list(areas[area]).slice(0, MAX_ROWS).flatMap((r) => {
      const id = ok(r.id) ?? area;   // counted rows have no record of their own
      if (id === area && !count(r.n)) return [];
      const said = SAY[area]!(r, ok);
      return said ? [item(area, id, said, sinceDay(r.since), day(r.due), now)] : [];
    })),
    failed: Array.isArray(o.failed) ? (Object.keys(SAY) as TodoArea[]).filter((a) => (o.failed as unknown[]).includes(a) && !known.includes(a)) : [],
    store: o.store === true,
  };
}

/** App accounts that wait for approval (accounts.ts): from the interest form (Resiliency), or a volunteer's or donor's own sign-up (any staff member). */
async function accountsToCheck(env: Env, area: "accounts" | "signups"): Promise<TodoItem[]> {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n, MIN(created_at) AS oldest FROM member_invites WHERE status = 'review' AND (source = 'signup') = ?")
    .bind(area === "signups" ? 1 : 0).first<{ n: number; oldest: number | null }>();
  if (!r?.n) return [];
  const title = `${area === "signups" ? some(r.n, "volunteer or donor account", "volunteer or donor accounts") : some(r.n, "app account", "app accounts")} to approve`;
  return [item(area, area, { title, n: r.n }, r.oldest ? etDay(r.oldest * 1000) : null, null)];
}

/** Every daily reminder went out and there is still no account (invite-reminders.ts): staff call. */
async function accountsToCall(env: Env): Promise<TodoItem[]> {
  const { n, since } = await countToCall(env);
  return n ? [item("toCall", "toCall", { title: `${some(n, "person", "people")} to call about their app account`, detail: "They had every reminder", n }, since ? etDay(since * 1000) : null, null)] : [];
}

async function dogRecords(c: C): Promise<TodoItem[]> {
  return (await staffDue(c)).items.slice(0, MAX_ROWS).map((d) =>
    item("dogRecords", `${d.handlerId}:${d.what}:${d.dueOn}`, { title: `${d.dogName}: ${d.what}`, detail: `Handler: ${d.handlerName}` }, null, d.dueOn));
}

// ── routes ───────────────────────────────────────────────────────────────────

export const todo = new Hono<{ Bindings: Env; Variables: Vars }>();
todo.use("*", requireSession);

const refused = (e: unknown) => e instanceof SalesforceError && e.code === "forbidden";
/** Why a list is missing, for the log. Anything that isn't Salesforce trouble is a fault here, and still only costs its own list. */
const note = (what: string, e: unknown) => console.error("todo", what, e instanceof SalesforceError ? e.code : e instanceof Error ? e.name : "error");

todo.get("/", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  const mock = useMock(c.env, c.req.url), s = c.get("session");
  // Follow-ups first and alone: if the Salesforce sign-in needs renewing, that happens once, before the rest go out together.
  let work: WorkItem[] | null = null, more = 0, trouble: unknown = null;
  try {
    ({ items: work, more } = await source(c).work("all"));
  } catch (e) {
    if (e instanceof SalesforceError && e.code === "auth") return handleSfError(c, e);
    trouble = e;
    note("followups", e);
  }
  const [sf, dogs, accounts, signups, toCall, who] = await Promise.allSettled([
    (mock ? mockTodo(mockMyTrack(c.env).track, SchedulePeople.meOf(s)) : apex<unknown>(c.env, s, "GET", "/todo/list")).then((x) => forMe(x, c.env, SchedulePeople.meOf(s))), dogRecords(c),
    accountsToCheck(c.env, "accounts"), accountsToCheck(c.env, "signups"), accountsToCall(c.env), trackNow(c),
  ]);
  if (sf.status === "rejected") note("list", sf.reason);
  // Nothing from Salesforce at all: say so, rather than show a list that looks short.
  if (trouble && sf.status === "rejected") return c.json({ error: safeError(trouble) }, 502);

  const got = sf.status === "fulfilled" ? cleanTodo(sf.value, mock) : { tracks: [], areas: [], items: [], failed: [], store: false };
  if (s.profileId && got.items.some((i) => i.area === "asks")) {
    // Under a shared login: only what waits on this person, and who asked by name (team-chat-people.ts).
    const asks = await (await ChatPeople.open(c.env, s)).asks(got.items.filter((i) => i.area === "asks"), (mock ? mockMyTrack(c.env) : await myTrack(c)).track);
    got.items = [...got.items.filter((i) => i.area !== "asks"), ...asks.map(({ asker, toOne, ...i }) => ({ ...i, title: asker ? `${asker} asked` : i.title, detail: toOne ? "Asked you" : i.detail }))];
  }
  const out: TodoData = {
    asOf: new Date().toISOString(), tracks: got.tracks, areas: got.areas, work: [], withOthers: {}, more, items: got.items, failed: got.failed,
    listFailed: sf.status === "rejected", shop: got.store && (mock || shopConfigured(c.env)),
  };
  if (work) {
    out.areas.push("followups");
    for (const w of work) {
      if (w.mine || w.assignedToId === null) out.work.push(w);
      else out.withOthers[w.track] = (out.withOthers[w.track] ?? 0) + 1;
    }
  } else out.failed.push("followups");
  if (who.status === "rejected" && !refused(who.reason)) note("track", who.reason);
  for (const [area, r] of [["dogRecords", dogs], ["accounts", accounts], ["signups", signups], ["toCall", toCall]] as const) {
    // Salesforce refuses dog records to whoever may not work in them. App accounts are the app's own, so nothing there refuses them, and who this
    // is decides, as in accounts.ts: an interest form's go by track, anyone can approve a volunteer's or donor's, and whoever only runs classes has neither.
    if (area === "dogRecords") {
      if (mock && got.tracks.length > 0 && !got.tracks.includes("k9")) continue;
    } else if (who.status === "rejected") {
      if (!refused(who.reason)) out.failed.push(area);
      continue;
    } else if (who.value.track === "facilitator" || (area !== "signups" && who.value.track && who.value.track !== TODO_AREAS[area].track)) continue;
    if (r.status === "fulfilled") {
      out.areas.push(area);
      out.items.push(...r.value);
    } else if (!refused(r.reason)) {
      note(area, r.reason);
      out.failed.push(area);
    }
  }
  out.items.sort(byUrgency);
  return c.json(out);
});

function safeError(e: unknown): string {
  try {
    return sfAnswer(e).error;
  } catch {
    return "salesforce_unavailable";
  }
}

todo.get("/shop", async (c) => {
  if (c.req.url.includes("?")) return c.json({ error: "bad_request" }, 400);
  let orders;
  try {
    orders = await openOrders(c);
  } catch (e) {
    if (refused(e)) return c.json({ error: "store_only" }, 403);
    return handleSfError(c, e);
  }
  const out: TodoShop = {
    ok: orders !== null,
    items: (orders ?? []).filter((o) => o.step === "print" || o.step === "ship").map((o) => item("orders", String(o.id), {
      title: `Order ${o.number}`, late: o.late,
      detail: [o.step === "print" ? `Print ${some(o.toPrint, "ornament", "ornaments")}, then ship` : "Ready to ship", o.missing && "not in ShipStation yet"].filter(Boolean).join(" · "),
    }, o.placedAt ? etDay(Date.parse(o.placedAt)) : null, null)).sort(byUrgency),
  };
  return c.json(out);
});

// ── sample data (localhost only; everyone and everything here is made up) ────

/** On a track (DEV_MOCK_TRACK): what its permission set group opens, and the requests anyone can decide or carry out. */
async function mockTodo(track: TrackKey | null, me: string): Promise<unknown> {
  const all = await mockLists(track, me);
  if (!track) return all;
  const open: Record<TrackKey, TodoArea[]> = { resiliency: ["missedSessions", "recordings", "weeklyChecks", "classQuestions", "classRecords", "binders"], facilitator: ["classQuestions"], k9: ["quizzes", "dogQuestions", "sessions", "uploads", "heats", "dogReviews", "paidApps"], community: ["volunteerHours", "hoursToApprove", "volunteerOutreach"] };
  for (const t of ["resiliency", "k9", "community"] as const) open[t].push("social");
  return { ...all, tracks: [track], store: track === "community", areas: Object.fromEntries(Object.entries(all.areas).filter(([a]) => ["asks", "meetings", ...(track === "facilitator" ? [] : ["bookings"]), "approvals", "approved", ...open[track]].includes(a))) };
}
async function mockLists(track: TrackKey | null, me: string) {
  const d = (n: number) => etDay(Date.now() + n * 86_400_000);
  return {
    tracks: [], failed: [], store: true,
    areas: {
      asks: sampleAsks(track),
      bookings: await sampleBookingsWaiting(track),
      meetings: await sampleAskedTo(me),
      approvals: [
        { id: "a0XSAMPLE0000701", ref: "REQ-0007", kind: "message", who: "Sample Coordinator", since: d(-1) },
        { id: "a0XSAMPLE0000702", ref: "REQ-0005", kind: "k9cost", who: "Sample Trainer", since: d(-4) },
      ],
      approved: [{ id: "a0XSAMPLE0000703", ref: "REQ-0003", kind: "export", since: d(-2), due: d(5) }],
      boardActions: [{ id: "a0XSAMPLE0000704", packet: "2026-Q4-BR02", ref: "D-3", cycleId: null, since: d(-20), due: d(-2) }],
      boardNotes: [{ id: "a0XSAMPLE0000705", packet: "2027-Q1-BR01", n: 2, since: d(-1), due: d(3) }],
      boardMeetings: sampleBoardMeetingsWaiting(),
      formErrors: [],
      binders: [
        { id: "a0XSAMPLE0000711", who: "Tom Okafor", cohort: "Sample Cohort 3", since: d(-6) },
        { id: "a0XSAMPLE0000712", who: "Alicia Moreno", cohort: "Sample Cohort 3", since: d(-2) },
      ],
      missedSessions: [{ id: "a0XSAMPLE0004901", who: "Nia Torres", cohort: "Cohort 7 (sample, Wednesdays)", weeks: [1, 3], week1: false, since: d(-6) }, { id: "a0XSAMPLE0004903", who: "Peter Lund", cohort: "Cohort 5 (sample, in progress)", weeks: [1], week1: true, since: d(-9) }],
      recordings: [{ id: "a0XSAMPLE0000721", cohortId: "a0YSAMPLE000005", cohort: "Cohort 5 (sample, in progress)", week: 3, since: d(-1) }],
      weeklyChecks: [{ n: 2 }],
      quizzes: [{ id: "a0XSAMPLE0000731", who: "Sample Handler", module: "Reading your dog", since: d(-3) }],
      classQuestions: [{ n: 3, since: d(-3) }],
      dogQuestions: [{ n: 2, since: d(-2) }],
      classRecords: sampleRecordsWaiting("Sample Staff"),
      uploads: [{ n: 4, since: d(-5) }],
      sessions: [{ id: "a0XSAMPLE0009005", who: "Marcus Bell", dog: "Scout", todo: "notes", since: d(-1) }, { id: "a0XSAMPLE0009004", who: "Tom Okafor", dog: "Atlas", todo: "time", since: d(-6) }, { id: "a0XSAMPLE0009003", who: "Dana Whitfield", dog: "Juniper", todo: "time", since: d(-2) }],
      heats: [{ id: "a0XSAMPLE0009101", dogId: "a0XSAMPLE0009001", dog: "Luna (sample dog)", who: "Sample Handler", since: d(-1) }],
      dogReviews: mockK9().open.filter((a) => a.stage === "Application Submitted" || a.stage === "Fee Paid").map((a) => ({ id: a.id, who: a.name, since: a.submittedOn })),
      paidApps: [{ id: "a0XSAMPLE0009201", personId: null, who: "Jordan Sample", why: "Invalid email address: Veterinarian Email", since: d(0) }],
      posts: [{ n: 2, since: d(0) }],
      volunteerHours: [{ id: "701SAMPLE000006AAA", event: "Sample pantry day", n: 3, since: d(-4) }],
      hoursToApprove: [{ id: "a1HSAMPLE000501", who: "Casey Testperson", since: d(-5) }, { id: "a1HSAMPLE000502", who: "Emery Fictional", since: d(-3) }, { id: "a1HSAMPLE000503", who: "Devon Madeup", since: d(-1) }],
      volunteerOutreach: sampleOutreachWaiting(),
      leaderboard: [{ id: "a1RSAMPLE000101", who: "Marcus B.", event: "deadlift", since: d(-2) }, { id: "a1RSAMPLE000102", who: "Dana W.", event: "run1", since: d(-1) }],
      grants: [
        { id: "a0XSAMPLE0000741", who: "Sample Community Foundation", what: "Interim report", kind: "Interim Report", due: d(-3) },
        { id: "a0XSAMPLE0000742", who: "Example Family Fund", what: "Final report", kind: "Final Report", due: d(18) },
      ],
      recurring: [{ id: "a0XSAMPLE0000751", who: "Sample Donor One", kind: "failed", n: 2 }, { id: "a0XSAMPLE0000752", who: "Sample Donor Two", kind: "paused", n: 0 }],
      thanks: [
        { id: "a0XSAMPLE0000761", who: "Sample Donor Three", kind: "Gift to mail", failed: false, since: d(-3) },
        { id: "a0XSAMPLE0000762", who: "Sample Donor Four", kind: "Email", failed: true, since: d(-1) },
      ],
      giftCheck: [{ id: "giftCheck", n: 4 }],
      registrations: sampleRegistrationsWaiting(),
      feedback: sampleFeedbackWaiting(),
      social: track === "facilitator" ? [] : sampleSocialWaiting(track),
      cards: sampleCardsWaiting(),
      invoices: sampleInvoicesWaiting("Sample Staff"),
    },
  };
}
