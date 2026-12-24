// Planning Resiliency classes, staff side: who is expected next, who has missed sessions, facilitators' notes, and how long
// people take on forms (Seth and A.J., Dec 23 2026). Shared by the Worker (next-class.ts, class-notes.ts, form-time.ts) and
// the pages. The seat and missed-session rules are Salesforce's (WCF_CohortSeats, WCF_ClassRules); nothing here decides them.

/** Someone with a place in the class ("enrolled"), held a place until they answer ("held"), or waiting for one. */
export interface NextPerson {
  /** What a change names: their enrollment or their offer. Null while they wait. */
  ref: string | null;
  state: "enrolled" | "held" | "waiting";
  personId: string;
  name: string;
  since: string | null;
  /** The dates they picked. Both null: any time. */
  from: string | null;
  to: string | null;
  /** Whether this class starts inside those dates. Null: nothing to compare. */
  fits: boolean | null;
  own: boolean;
  /** Had a place in this class before, or an offer that closed. */
  before: boolean;
}
export interface MissedPerson {
  enrollment: string; personId: string; name: string; cohortId: string; cohort: string;
  /** Weeks missed, and weeks with a make-up still open (not counted yet). */
  weeks: number[]; open: number[];
  atLimit: boolean; canMove: boolean; keep: boolean;
}
export interface MissRule { on: boolean; misses: number; inARow: boolean }
export interface NextClass {
  asOf: string; today: string;
  classes: { id: string; name: string; start: string | null }[];
  cohort: { id: string; name: string; start: string | null; dayTime: string | null; capacity: number; offering: boolean } | null;
  expected: NextPerson[]; waiting: NextPerson[]; waitingTotal: number;
  missed: MissedPerson[]; rule: MissRule; canSetRule: boolean;
}
export interface SeatChange { cohort: string; out: string | null; person: string | null; reason: string | null }
export const REASON_MAX = 255;
export const MAX_MISSES = 6;

export const missWords = (r: Pick<MissRule, "misses" | "inARow">): string =>
  `${r.misses} ${r.misses === 1 ? "session" : "sessions"}${r.inARow && r.misses > 1 ? " in a row" : ""}`;

/** The person the seat rules would offer to next: the longest wait whose dates fit and who hasn't had this class before. */
export const nextInLine = (waiting: NextPerson[]): NextPerson | null => waiting.find((p) => !p.before && p.fits !== false) ?? null;

// ── facilitators' notes ──────────────────────────────────────────────────────

export const CLASS_NOTE_MAX = 1000;
export interface ClassNote { id: string; tookPart: string | null; text: string | null; /** From this class, not an earlier one. */ here: boolean; cohort: string | null; on: string | null; by: string | null }
export interface ClassNotePerson { personId: string; name: string; left: boolean; own: boolean; notes: ClassNote[] }
export interface ClassNotes { cohort: { id: string; name: string; status: string; start: string | null }; people: ClassNotePerson[]; choices: string[] }
export interface ClassNoteInput { cohort: string; person: string; tookPart: string | null; text: string | null }

// ── time on forms ────────────────────────────────────────────────────────────

export interface QuickForm { personId: string; name: string; seconds: number; on: string | null }
/** people and usual are null while fewer than 5 people have handed the form in. */
export interface FormTime { form: string; people: number | null; usual: number | null; parts: { key: string; usual: number }[]; quick: QuickForm[] }
export interface FormTimes { asOf: string; forms: FormTime[] }

/** "3 min 10 sec", "45 sec", "1 hr 5 min". */
export function howLong(s: number): string {
  if (s < 60) return `${s} sec`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (h) return `${h} hr${m ? ` ${m} min` : ""}`;
  return `${m} min${r && m < 10 ? ` ${r} sec` : ""}`;
}
