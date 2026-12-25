// Battle buddies and the Mission Brief timer in a Resiliency class (Seth and A.J., Dec 24 2026). Two classmates, or three when
// the number is odd, call each other for about five minutes once a week, in every week of the class. Shared by the Worker
// (worker/buddies.ts, worker/member-buddies.ts) and the pages. No browser or Worker globals here.

/** Calls that keep a group on track, out of any four weeks in a row. */
export const GOAL = 3;
const WEEKS = 4;

// ── staff ────────────────────────────────────────────────────────────────────

/** id: their place in the class. group: who they are with, null without a buddy. own: the signed-in person, who can't pair themself. */
export interface BuddyPerson { id: string; name: string; team: string | null; own: boolean; group: string | null }
/** since: the day it was made. talked: the Mondays of the weeks they said they talked, this week and the four before it. */
export interface BuddyGroup { id: string; since: string; talked: string[] }
export interface StaffBuddies {
  asOf: string;
  /** This week's Monday, Eastern. */
  week: string;
  cohort: { id: string; name: string; finished: boolean; starts: string | null };
  people: BuddyPerson[];
  groups: BuddyGroup[];
}

const DAY = 86_400_000;
const plus = (day: string, n: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** The Monday its week began. */
export const mondayOf = (day: string): string => plus(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));

/** How a group is doing: this week, and the finished weeks since both the class and the group began (four at most). */
export function talkedLately(g: BuddyGroup, week: string, starts: string | null): { thisWeek: boolean; of: number; count: number; behind: boolean } {
  const from = [mondayOf(g.since), starts ? mondayOf(starts) : week].sort()[1];
  const over = Array.from({ length: WEEKS }, (_, i) => plus(week, -7 * (i + 1))).filter((w) => w >= from);
  const count = over.filter((w) => g.talked.includes(w)).length;
  return { thisWeek: g.talked.includes(week), of: over.length, count, behind: over.length === WEEKS && count < GOAL };
}

/** Pairs for everyone still without a buddy: people on the same team together where that works, and one group of three when the number is odd. */
export function suggestGroups(people: BuddyPerson[]): BuddyPerson[][] {
  const free = people.filter((p) => !p.group && !p.own);
  if (free.length < 2) return [];
  const left: BuddyPerson[] = [], out: BuddyPerson[][] = [];
  for (const team of new Set(free.map((p) => p.team))) {
    const mates = free.filter((p) => p.team === team);
    while (mates.length > 1) out.push(mates.splice(0, 2));
    left.push(...mates);
  }
  while (left.length > 1) out.push(left.splice(0, 2));
  if (left[0]) {
    const last = left[0];
    (out.find((g) => g[0].team === last.team && g[1].team === last.team) ?? out[out.length - 1]).push(last);
  }
  return out;
}

// ── the member's own ─────────────────────────────────────────────────────────

/** phone: ten digits, only when that person chose to show it to this group. */
export interface Buddy { name: string; photo: string | null; phone: string | null }
export interface MemberBuddies {
  buddy: {
    people: Buddy[];
    /** This week's Monday, Eastern. */
    week: string;
    talked: boolean;
    /** This member pressed it, so they can take it back. */
    byMe: boolean;
    /** The class is running this week, so the reminder is on My steps. */
    due: boolean;
    /** The week of the class they are in. */
    lesson: number;
    /** The number they show, or null. */
    phone: string | null;
  } | null;
}
export const sundayOf = (week: string): string => plus(week, 6);

/** Ten digits from however someone writes a US number, or null. */
export function phoneDigits(s: string): string | null {
  if (!/^[\d\s().+-]{10,20}$/.test(s.trim())) return null;
  const d = s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? d : null;
}
export const phoneShown = (d: string): string => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;

/** "Alex P." or "Alex P. and Casey N." */
export const buddyNames = (people: { name: string }[]): string => people.map((p) => p.name).join(" and ");

// ── the Mission Brief timer ──────────────────────────────────────────────────

/** Minutes to write a plan, and seconds each person has to say it. */
export const WRITE_MINUTES = [2, 3, 5] as const;
export const SPEAK_SECONDS = 30;

/** Who briefs when: the people who didn't offer first, in a mixed order, then the ones who did. Nobody who isn't there. */
export function briefOrder<T extends { id: string }>(people: T[], offered: ReadonlySet<string>, away: ReadonlySet<string>, random: () => number = Math.random): T[] {
  const mix = (list: T[]): T[] => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  const here = people.filter((p) => !away.has(p.id));
  return [...mix(here.filter((p) => !offered.has(p.id))), ...mix(here.filter((p) => offered.has(p.id)))];
}
/** 125 = "2:05" */
export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
