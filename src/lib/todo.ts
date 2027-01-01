// Everything waiting on a staff member, grouped by track. Shared by the pages (Home, and "Everything waiting" at /work) and the Worker
// (worker/todo.ts), which joins follow-ups, the lists in Salesforce, dog records, app accounts and shop orders.

import { mustDecide } from "./trying";
import type { WorkItem } from "./types";

/**
 * Whose work each kind is (Seth, Dec 23 2026: "make management for tracks"). Salesforce gives someone on a track that
 * track's work, and whatever a role held on top of it adds (src/lib/tracks.ts). Leadership's rows go to the person they
 * are assigned to, or by role.
 */
export const TODO_TRACKS = [
  /** What other staff asked them for in Team chat or to a meeting, and the calls members asked for or have with them. Always first. */
  { key: "team", label: "Asked of you" },
  { key: "resiliency", label: "Resiliency" },
  { key: "k9", label: "Service dog" },
  { key: "community", label: "Community relations" },
  { key: "fundraising", label: "Fundraising" },
  { key: "leadership", label: "Leadership" },
] as const;
export type TodoTrack = (typeof TODO_TRACKS)[number]["key"];

interface AreaInfo { track: TodoTrack; label: string; one: string; many: string; page: string; href: string }
/** Each kind of work: its track, what it is called (as a heading, and after a number), and the page where it is done. In the order shown when nothing is late. */
const AREAS = {
  asks: { track: "team", label: "Asks in Team chat", one: "ask in Team chat", many: "asks in Team chat", page: "Team chat", href: "/team-chat?show=me" },
  bookings: { track: "team", label: "Bookings", one: "call to set, today or to finish", many: "calls to set, today or to finish", page: "Bookings", href: "/calendar?tab=bookings" },
  meetings: { track: "team", label: "Meetings to answer", one: "meeting to answer", many: "meetings to answer", page: "Meetings", href: "/calendar?tab=meetings" },
  followups: { track: "resiliency", label: "Follow-ups", one: "follow-up", many: "follow-ups", page: "All follow-ups", href: "/work?filter=all" },
  unreached: { track: "resiliency", label: "Couldn’t reach them", one: "person we couldn’t reach", many: "people we couldn’t reach", page: "everyone we couldn’t reach", href: "/work?filter=unreached" },
  accounts: { track: "resiliency", label: "App accounts to approve", one: "app account to approve", many: "app accounts to approve", page: "Participants", href: "/people#accounts" },
  toCall: { track: "resiliency", label: "No app account after the reminders", one: "person to call about their app account", many: "people to call about their app account", page: "Participants", href: "/people#to-call" },
  missedSessions: { track: "resiliency", label: "Missed classes to review", one: "person who missed classes to review", many: "people who missed classes to review", page: "Next class", href: "/resiliency/next#nc-missed" },
  recordings: { track: "resiliency", label: "Make-up recordings to approve", one: "make-up recording to approve", many: "make-up recordings to approve", page: "Resiliency", href: "/resiliency" },
  weeklyChecks: { track: "resiliency", label: "Weekly checks to approve", one: "weekly check to approve", many: "weekly checks to approve", page: "Weekly checks", href: "/weekly-checks" },
  classQuestions: { track: "resiliency", label: "Workbook questions to answer", one: "workbook question to answer", many: "workbook questions to answer", page: "Workbook questions", href: "/workbook?side=class" },
  classRecords: { track: "resiliency", label: "Class records", one: "class record to file or check", many: "class records to file or check", page: "Class records", href: "/resiliency/records" },
  leaderboard: { track: "resiliency", label: "Leaderboard results to check", one: "leaderboard result to check", many: "leaderboard results to check", page: "Member fitness", href: "/fitness?tab=leaderboard" },
  binders: { track: "resiliency", label: "Binders to mail", one: "binder to mail", many: "binders to mail", page: "Resiliency", href: "/resiliency#binders" },
  dogReviews: { track: "k9", label: "Service dog applications to review", one: "service dog application to review", many: "service dog applications to review", page: "Service dog", href: "/service-dog" },
  paidApps: { track: "k9", label: "Applications that haven’t saved", one: "application that hasn’t saved", many: "applications that haven’t saved", page: "Service dog", href: "/service-dog" },
  quizzes: { track: "k9", label: "Quiz answers to mark", one: "quiz answer to mark", many: "quiz answers to mark", page: "Handler training", href: "/training#to-mark" },
  sessions: { track: "k9", label: "One-on-one sessions", one: "one-on-one session to set or write up", many: "one-on-one sessions to set or write up", page: "One-on-one sessions", href: "/training/one-on-one" },
  dogQuestions: { track: "k9", label: "Handlers’ questions to answer", one: "handler’s question to answer", many: "handlers’ questions to answer", page: "Handler questions", href: "/workbook?side=dogs" },
  dogRecords: { track: "k9", label: "Dog records due", one: "dog record due", many: "dog records due", page: "Handler uploads", href: "/service-dog/uploads#due" },
  uploads: { track: "k9", label: "Handler uploads to look at", one: "handler upload to look at", many: "handler uploads to look at", page: "Handler uploads", href: "/service-dog/uploads#uploads" },
  heats: { track: "k9", label: "Dog heats to look at", one: "dog heat to look at", many: "dog heats to look at", page: "Dogs", href: "/service-dog/dogs?tab=heat" },
  posts: { track: "community", label: "Community posts to read", one: "community post to read", many: "community posts to read", page: "Member community", href: "/member-community" },
  signups: { track: "community", label: "Volunteer and donor accounts to approve", one: "volunteer or donor account to approve", many: "volunteer and donor accounts to approve", page: "Participants", href: "/people#accounts" },
  orders: { track: "community", label: "Shop orders", one: "shop order", many: "shop orders", page: "Store orders", href: "/store" },
  volunteerHours: { track: "community", label: "Volunteer hours to add", one: "volunteer without hours yet", many: "volunteers without hours yet", page: "Event check-in", href: "/check-in" },
  hoursToApprove: { track: "community", label: "Volunteer hours to approve", one: "entry of volunteer hours to approve", many: "entries of volunteer hours to approve", page: "Volunteers", href: "/volunteers?tab=approve" },
  volunteerOutreach: { track: "community", label: "Outreach volunteers asked for", one: "follow-up an outreach volunteer asked for", many: "follow-ups outreach volunteers asked for", page: "Outreach volunteers", href: "/volunteers?tab=outreach" },
  grants: { track: "fundraising", label: "Grant reports due", one: "grant report due", many: "grant reports due", page: "Grants", href: "/development/grants/asks#gr-due" },
  recurring: { track: "fundraising", label: "Recurring gifts to check", one: "recurring gift to check", many: "recurring gifts to check", page: "Development", href: "/development#dev-recurring" },
  thanks: { track: "fundraising", label: "Donor thank-yous", one: "donor to thank", many: "donors to thank", page: "Thank-yous", href: "/development/thank-yous" },
  giftCheck: { track: "fundraising", label: "Payments to sort", one: "payment to sort", many: "payments to sort", page: "Giving", href: "/development/giving#giving-check" },
  approvals: { track: "leadership", label: "Approvals to decide", one: "approval to decide", many: "approvals to decide", page: "Approvals", href: "/approvals" },
  approved: { track: "leadership", label: "Your approved requests", one: "approved request to carry out", many: "approved requests to carry out", page: "Approvals", href: "/approvals?show=mine" },
  boardActions: { track: "leadership", label: "Board actions to finish", one: "board action to finish", many: "board actions to finish", page: "Board reviews", href: "/board/reviews#decisions" },
  boardNotes: { track: "leadership", label: "Board questions to answer", one: "board question to answer", many: "board questions to answer", page: "Board reviews", href: "/board/reviews" },
  boardMeetings: { track: "leadership", label: "Board meetings to finish", one: "board meeting to finish", many: "board meetings to finish", page: "Board", href: "/board" },
  registrations: { track: "leadership", label: "State registrations due", one: "state registration due", many: "state registrations due", page: "State registrations", href: "/state-registrations" },
  cards: { track: "leadership", label: "Card statements", one: "card statement to pay or add", many: "card statements to pay or add", page: "Card statements", href: "/finance/cards" },
  social: { track: "community", label: "Social messages to answer", one: "social message to answer", many: "social messages to answer", page: "Social messages", href: "/social" },
  feedback: { track: "leadership", label: "Feedback to read", one: "piece of feedback to read", many: "pieces of feedback to read", page: "Feedback", href: "/feedback?tab=all" },
  invoices: { track: "leadership", label: "Instructor invoices", one: "instructor invoice to settle", many: "instructor invoices to settle", page: "Instructor invoices", href: "/finance/invoices" },
  formErrors: { track: "leadership", label: "Website form problems", one: "website form problem", many: "website form problems", page: "Systems", href: "/systems#ferr" },
} as const satisfies Record<string, AreaInfo>;
export type TodoArea = keyof typeof AREAS;
export const TODO_AREAS: Record<TodoArea, AreaInfo> = AREAS;
export const TODO_AREA_KEYS = Object.keys(AREAS) as TodoArea[];

/** One row that isn't a follow-up. Never a score, a note, a request's wording or an amount. */
export interface TodoItem {
  area: TodoArea;
  id: string;
  title: string;
  detail: string | null;
  /** Where it is done: a page in the app. */
  href: string;
  /** YYYY-MM-DD: waiting since, and due by. */
  since: string | null;
  due: string | null;
  late: boolean;
  /** How many things this row stands for. */
  n: number;
  /** Someone may need help now: Home says so above everything else. */
  now?: true;
}
export interface TodoData {
  asOf: string;
  /** Tracks this person manages. Empty for leadership. */
  tracks: TodoTrack[];
  /** Every area they may work in, with or without anything waiting. */
  areas: TodoArea[];
  /** Follow-ups that are theirs or nobody's yet. */
  work: WorkItem[];
  /** Follow-ups other staff are on, by track. */
  withOthers: Partial<Record<TodoTrack, number>>;
  /** Follow-ups the list left out because it is so long (at least that many). */
  more: number;
  items: TodoItem[];
  /** Areas that couldn't be checked just now. */
  failed: TodoArea[];
  /** Salesforce's list didn't answer at all, so which areas are missing isn't known. */
  listFailed: boolean;
  /** This person follows shop orders: ask for them separately, because the website can be slow. */
  shop: boolean;
}
/** What a list says when it left some follow-ups out, or null. */
export const moreText = (n: number): string | null => (n > 0
  ? `This list is too long to show whole: at least ${n} more follow-up${n === 1 ? " isn’t" : "s aren’t"} here. High-risk results come first, then the rest by how urgent they are.` : null);
export interface TodoShop { ok: boolean; items: TodoItem[] }

export interface TodoGroup {
  area: TodoArea;
  /** How many things are waiting, and how many of them are late. */
  count: number;
  late: number;
  urgent: boolean;
  work: WorkItem[];
  items: TodoItem[];
}
export interface TodoSection { track: TodoTrack; label: string; count: number; late: number; groups: TodoGroup[]; withOthers: number }

/** What can't wait at all, then late, then the soonest due, then the longest wait. */
export function byUrgency(a: TodoItem, b: TodoItem): number {
  return Number(b.now ?? false) - Number(a.now ?? false) || Number(b.late) - Number(a.late) || (a.due ?? "9999").localeCompare(b.due ?? "9999") || (a.since ?? "9999").localeCompare(b.since ?? "9999") || a.title.localeCompare(b.title);
}

/**
 * What to show, by track. show "yours" = everything they may work in: for someone on a track, that is their track's work
 * and what any other role of theirs adds, such as flagged follow-ups for a safety responder. Kinds of work with something
 * urgent or late come first inside a track.
 */
export function todoSections(d: TodoData, shop: TodoShop | null, show: TodoTrack | "yours"): TodoSection[] {
  const items = [...d.items, ...(shop?.items ?? [])];
  return TODO_TRACKS.filter((t) => show === "yours" || t.key === show).map(({ key, label }) => {
    const groups = (["followups", "unreached"] as const).flatMap((area): TodoGroup[] => {
      const work = d.work.filter((w) => w.track === key && (w.trying !== null) === (area === "unreached"));
      return work.length === 0 ? [] : [{
        area, count: work.length, late: work.filter((w) => w.overdue).length, urgent: work.some((w) => (area === "followups" ? w.priority === 1 : mustDecide(w.trying))), work, items: [],
      }];
    });
    for (const area of TODO_AREA_KEYS) {
      if (TODO_AREAS[area].track !== key) continue;
      const rows = items.filter((i) => i.area === area).sort(byUrgency);
      if (rows.length === 0) continue;
      groups.push({ area, count: sum(rows), late: sum(rows.filter((i) => i.late)), urgent: rows.some((i) => i.now), work: [], items: rows });
    }
    const rank = (g: TodoGroup) => (g.urgent ? 0 : g.late > 0 ? 1 : 2);
    groups.sort((a, b) => rank(a) - rank(b));   // sort() is stable: ties keep the order above
    return {
      track: key, label, groups, count: groups.reduce((n, g) => n + g.count, 0), late: groups.reduce((n, g) => n + g.late, 0),
      withOthers: d.withOthers[key] ?? 0,
    };
  });
}
/**
 * The rows to draw before "Show all" is pressed: the first few, and every urgent follow-up (a high-risk result, someone who asked
 * for a call, anything late: the ones Home lists for today) however many there are. A list only one longer is drawn whole.
 */
export function firstRows(g: Pick<TodoGroup, "work" | "items">, first: number): Pick<TodoGroup, "work" | "items"> {
  if (g.work.length + g.items.length <= first * 1.25) return { work: g.work, items: g.items };
  // Salesforce puts the longest wait first, so a call asked for today is the last row: it must not wait behind "Show all".
  return { work: g.work.filter((w, i) => i < first || w.priority === 1 || callToday(w)), items: g.items.filter((i, at) => at < first || i.now) };
}
const said = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const sum = (rows: TodoItem[]) => rows.reduce((n, i) => n + i.n, 0);

/** Areas with nothing waiting, for the "nothing waiting in" line: only ones that were checked. */
export function clearAreas(d: TodoData, shop: TodoShop | null, show: TodoTrack | "yours"): TodoArea[] {
  const busy = new Set<TodoArea>([...d.items, ...(shop?.items ?? [])].map((i) => i.area));
  const areas: TodoArea[] = shop?.ok ? [...d.areas, "orders"] : d.areas;
  return TODO_AREA_KEYS.filter((a) => a !== "followups" && a !== "unreached" && areas.includes(a) && !busy.has(a) && !d.failed.includes(a)
    && (show === "yours" || TODO_AREAS[a].track === show));
}

// ── Home ─────────────────────────────────────────────────────────────────────

/**
 * Reach out today: a high-risk result, someone who asked for a call, or anything late. Theirs or nobody's yet. Someone staff couldn't
 * reach has their own list on Home, and is here only once the automatic emails ended or the date set for them is past.
 */
export const callToday = (w: Pick<WorkItem, "priority" | "reason" | "overdue" | "trying">): boolean =>
  w.overdue || (w.trying ? mustDecide(w.trying) : w.priority === 1 || w.reason === "Call Request");
/** Home's list of people staff couldn't reach who aren't in needsToday. */
export const stillTrying = (d: TodoData): WorkItem[] => d.work.filter((w) => w.trying !== null && !callToday(w));

/** Home's list: every follow-up that can't wait, in the order Salesforce gives (most urgent first). Never shortened. */
export const needsToday = (d: TodoData): WorkItem[] => d.work.filter(callToday);

/** Rows that aren't follow-ups and can't wait: Home names each one first. */
export const needsNow = (d: TodoData): TodoItem[] => d.items.filter((i) => i.now);

/** How many people that is: someone with two follow-ups is one person. An inquiry with no person's record counts on its own. */
export const peopleIn = (work: WorkItem[]): number => new Set(work.map((w) => w.personId ?? w.id)).size;

/** What was on that list when someone folded it away. A follow-up that has since turned late or high-risk counts as a new one. */
const foldKey = (w: WorkItem): string => `${w.id}|${w.overdue}|${w.priority}`;
export const foldedWith = (work: WorkItem[]): ReadonlySet<string> => new Set(work.map(foldKey));
/** A folded list stays folded only while everything on it was there when it was folded: nobody new is ever behind the fold. */
export const staysFolded = (seen: ReadonlySet<string> | null, work: WorkItem[]): boolean => seen !== null && work.every((w) => seen.has(foldKey(w)));

/** The one line beside the list's title, folded or open: how many people, and how many of the follow-ups are high-risk or late. */
export function todaySaid(work: WorkItem[]): string {
  const n = peopleIn(work), risk = work.filter((w) => w.priority === 1).length, late = work.filter((w) => w.overdue).length;
  return [`${n} ${n === 1 ? "person" : "people"}`, risk > 0 && `${risk} high-risk`, late > 0 && `${late} late`].filter(Boolean).join(", ");
}

/** What a follow-up that can wait is called after a number, by its reason. Two inquiries read as two inquiries, whichever form they used. */
const REASON_WORDS: Record<string, [one: string, many: string]> = {
  "New Interest": ["new interest form", "new interest forms"],
  "Service Dog Application": ["service dog applicant waiting", "service dog applicants waiting"],
  "Website Inquiry": ["inquiry", "inquiries"],
  "Partnership Inquiry": ["inquiry", "inquiries"],
  "Volunteer Application": ["volunteer application", "volunteer applications"],
  "Check-in Follow-up": ["check-in follow-up", "check-in follow-ups"],
};

export interface RestLine { area: TodoArea; count: number; late: number; text: string; href: string }
/**
 * Everything on their list that isn't in needsNow, needsToday or stillTrying, one short line for each kind of work, by track. The tracks someone is on
 * come first, after what someone asked them for. A track with nothing waiting is left out.
 */
export function restByTrack(d: TodoData, shop: TodoShop | null): { track: TodoTrack; label: string; lines: RestLine[] }[] {
  const rest = { ...d, items: d.items.filter((i) => !i.now), work: d.work.filter((w) => !callToday(w) && w.trying === null) };
  const first = (t: TodoTrack) => t === "team" || d.tracks.includes(t);
  return todoSections(rest, shop, "yours").filter((s) => s.count > 0)
    .sort((a, b) => Number(first(b.track)) - Number(first(a.track)))
    .map((s) => ({
      track: s.track, label: s.label,
      lines: s.groups.flatMap((g): RestLine[] => {
        if (g.area !== "followups") return [{ area: g.area, count: g.count, late: g.late, text: said(g.count, TODO_AREAS[g.area].one, TODO_AREAS[g.area].many), href: TODO_AREAS[g.area].href }];
        const by = new Map<string, number>();
        for (const w of g.work) {
          const key = (REASON_WORDS[w.reason] ?? [TODO_AREAS.followups.one, TODO_AREAS.followups.many]).join("|");
          by.set(key, (by.get(key) ?? 0) + 1);
        }
        return [...by].map(([words, n]) => ({ area: g.area, count: n, late: 0, text: said(n, words.split("|")[0], words.split("|")[1]), href: `/work?track=${s.track}` }));
      }),
    }));
}
