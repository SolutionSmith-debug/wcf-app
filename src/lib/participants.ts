// The Participants page (Seth, Dec 31 2026: "We also need to be able to see all participants in the Participants tab"): everyone who is or was in a
// WCF program, each person once, at one step, with where their app account stands. Salesforce (WCF_Participants) says who counts and what is on
// file; the step is worked out here, for the page and its counts alike.

import { classWords, standingWords } from "./standing";

/** A class on someone's record. status: Interested, Enrolled, Active, Completed or Withdrawn. */
export interface ParticipantClass { id: string | null; name: string; status: string }
/** active: has an account. invited: the emailed code still works. codeOut: it ran out, and they can ask for a new one on the sign-up page. review: waits for staff to approve. none: not invited. */
export type AccountState = "active" | "invited" | "codeOut" | "review" | "none";
export interface Participant {
  personId: string; name: string;
  /** Interest_Status__c, as Salesforce has it. */
  status: string | null;
  formOn: string | null; intakeOn: string | null;
  possibleDuplicate: boolean;
  /** Newest class first. */
  classes: ParticipantClass[];
  /** An application or a placed dog. */
  dogProgram: boolean; dogStage: string | null; hasDog: boolean;
  account: AccountState;
}
export interface ParticipantsData {
  asOf: string;
  /** The parts this person's Salesforce access leaves out. */
  closed: (keyof typeof CLOSED)[];
  /** Salesforce had more people than it sends. */
  more: boolean;
  /** false where member accounts aren't switched on: nobody's says anything then. */
  accounts: boolean;
  people: Participant[];
}
export const CLOSED = { interest: "interest forms", classes: "classes", checkins: "check-ins", dogs: "service dog applications and placed dogs" };

/** Where someone can be, in order. key is what the address holds (/people?stage=…). wait: they are between two steps, so how long is said. */
export const STAGES = [
  { key: "new", label: "Not invited yet", now: "Interest form in, not invited yet", next: "invite them to the intake", wait: true },
  { key: "invited", label: "Invited to intake", now: "Invited to intake, not done yet", next: "they do the intake check-in", wait: true },
  { key: "done", label: "Intake done", now: "Intake done, not on the class list yet", next: "put them on the list for a class", wait: true },
  { key: "waiting", label: "Waiting for a class", now: "Waiting for a class", next: "a seat in a class", wait: true },
  { key: "class", label: "In a class", now: "In a class", next: null, wait: false },
  { key: "finished", label: "Finished", now: "Finished the course", next: null, wait: false },
  { key: "quiet", label: "Hasn't answered", now: "Hasn't answered us", next: null, wait: false },
  { key: "left", label: "Left the program", now: "Left the program", next: null, wait: false },
  { key: "dog", label: "Service dog only", now: "Service dog program only", next: null, wait: false },
  { key: "other", label: "No step yet", now: "On file, no step yet", next: null, wait: false },
] as const;
export type StageKey = (typeof STAGES)[number]["key"];
const stageOf = (x: string | null): StageKey | null => STAGES.find((s) => s.key === x)?.key ?? null;

/** The account filter. An invitation holds after its code runs out, so nobody is on the list to invite twice. */
export const ACCOUNTS = [
  { key: "active", label: "Has one", of: ["active"] },
  { key: "invited", label: "Invited", of: ["invited", "codeOut"] },
  { key: "review", label: "Waiting for approval", of: ["review"] },
  { key: "none", label: "Not invited", of: ["none"] },
] as const satisfies readonly { key: string; label: string; of: readonly AccountState[] }[];
export type AccountKey = (typeof ACCOUNTS)[number]["key"];
const accountOf = (x: string | null): AccountKey | null => ACCOUNTS.find((a) => a.key === x)?.key ?? null;
export const ACCOUNT_WORDS: Record<AccountState, string> = {
  active: "Has an app account", invited: "Invited to the app", codeOut: "Invited to the app, the code ran out", review: "App account waits for approval", none: "Not invited to the app",
};

const BY_STATUS: Record<string, StageKey> = {
  Interested: "new", "Intake Invited": "invited", Assessed: "done", "Awaiting Cohort": "waiting", Enrolled: "class", Completed: "finished",
  Unresponsive: "quiet", Declined: "left", Disqualified: "left", Removed: "left",
};
/** Asking about a class isn't a seat in it (WCF_AppViews.IN_CLASS). */
const SEAT = ["Enrolled", "Active", "Completed"];
export const seats = (p: Pick<Participant, "classes">): ParticipantClass[] => p.classes.filter((c) => SEAT.includes(c.status));

/** Salesforce's status first. Older records have none, so their classes, their check-in and their dog say it. */
export function stepOf(p: Omit<Participant, "account">): StageKey {
  if (p.status) return Object.hasOwn(BY_STATUS, p.status) ? BY_STATUS[p.status] : "other";
  const mine = seats(p);
  if (mine.some((c) => c.status !== "Completed")) return "class";
  if (mine.length > 0) return "finished";
  if (p.classes.some((c) => c.status === "Withdrawn")) return "left";
  if (p.intakeOn) return "done";
  if (p.formOn) return "new";
  return p.dogProgram ? "dog" : "other";
}

export interface ParticipantRow extends Participant { stage: StageKey; /** Days since the interest form, for someone between two steps. */ days: number | null }
const daysSince = (day: string, today: string): number => Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);

/** Everyone with their step. today: the day in Florida, YYYY-MM-DD. */
export const withSteps = (people: Participant[], today: string): ParticipantRow[] => people.map((p) => {
  const stage = stepOf(p), wait = STAGES.some((s) => s.key === stage && s.wait);
  return { ...p, stage, days: wait && p.formOn ? Math.max(0, daysSince(p.formOn, today)) : null };
});

/** Who a step, an account filter and a class leave. One waiting step alone shows the longest wait first; everything else is by name, as Salesforce sends it. */
export function pick(rows: ParticipantRow[], by: Narrowed): ParticipantRow[] {
  const states: readonly AccountState[] | null = ACCOUNTS.find((a) => a.key === by.account)?.of ?? null;
  const got = rows.filter((r) => (!by.stage || r.stage === by.stage) && (!states || states.includes(r.account)) && (!by.cohort || seats(r).some((c) => sameId(c.id, by.cohort))));
  if (!STAGES.some((s) => s.key === by.stage && s.wait)) return got;
  return [...got].sort((a, b) => (a.formOn ?? "9999").localeCompare(b.formOn ?? "9999"));
}
/** An Id is the same in its 15 and its 18 character form. */
const sameId = (a: string | null, b: string | null): boolean => !!a && !!b && a.slice(0, 15) === b.slice(0, 15);

/** One line on where someone stands: the step, their class, and their dog. */
export function rowWords(p: ParticipantRow): string {
  const s = STAGES.find((x) => x.key === p.stage)!, mine = seats(p)[0];
  // A step that takes in several statuses says which one it is, and a status the app doesn't know is read as Salesforce has it.
  const now = p.stage === "left" ? (p.status ? standingWords(p.status) : "Left their class") : p.stage === "other" && p.status ? standingWords(p.status) : s.now;
  const dog = p.hasDog ? "Has a WCF dog" : p.dogProgram && p.dogStage ? `Service dog: ${classWords(p.dogStage)}` : p.dogProgram && p.stage !== "dog" ? "Service dog program" : null;
  return [mine?.name ? `${now} (${mine.name})` : now, dog].filter(Boolean).join(". ") + ".";
}

export const RECENT_DAYS = 14;
export interface RecentRow { personId: string; name: string; form: string | null; intake: string | null }
/** Interest forms and intakes of the last days, newest first, without anyone who has left the program. */
export function recentList(rows: ParticipantRow[], today: string): RecentRow[] {
  const lately = (day: string | null) => (day && daysSince(day, today) <= RECENT_DAYS ? day : null);
  const last = (r: RecentRow) => [r.form ?? "", r.intake ?? ""].sort()[1];
  return rows.filter((r) => r.stage !== "left")
    .map((r) => ({ personId: r.personId, name: r.name, form: lately(r.formOn), intake: lately(r.intakeOn) }))
    .filter((r) => r.form || r.intake)
    .sort((a, b) => last(b).localeCompare(last(a)));
}

/** What the list is narrowed to, as its address has it: /people?stage=…&account=…&class=<the class's Id>, each of them or none. */
export interface Narrowed { stage: StageKey | null; account: AccountKey | null; cohort: string | null }
export const narrowedIn = (q: URLSearchParams): Narrowed =>
  ({ stage: stageOf(q.get("stage")), account: accountOf(q.get("account")), cohort: /^[A-Za-z0-9]{15,18}$/.exec(q.get("class") ?? "")?.[0] ?? null });
export function peoplePath(by: Narrowed): string {
  const q = new URLSearchParams(Object.entries({ stage: by.stage, account: by.account, class: by.cohort }).filter((e): e is [string, string] => !!e[1]));
  return q.size > 0 ? `/people?${q}` : "/people";
}
