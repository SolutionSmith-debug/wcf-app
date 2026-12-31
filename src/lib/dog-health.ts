// A dog's heats, lab results, travel papers and family. Shared by the Worker (worker/dog-health.ts, worker/dogs.ts) and
// the pages, so both use the same rules. No browser or Worker globals here.
//
// Every date worked out here is an estimate for planning, never advice, and the pages say so. How often dogs come into heat:
// about every 7 months on average, normally 4 to 13 (Merck Veterinary Manual, breeding management of bitches); bleeding usually
// lasts 2 to 3 weeks (Cornell Riney Canine Health Center). Both read Dec 24 2026.
//
// A lab result's lines, and the range printed on its paper, follow src/lib/labs.ts. What a DNA report says is in src/lib/dog-dna.ts.

import type { DogDna, FamilyDna } from "./dog-dna";
import type { LabLine } from "./labs";

const DAY_MS = 86_400_000;
const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
export const plusDays = (day: string, n: number): string => new Date(at(day) + n * DAY_MS).toISOString().slice(0, 10);
export const daysApart = (from: string, to: string): number => Math.round((at(to) - at(from)) / DAY_MS);

/**
 * A dog's age as its page says it: whole months up to two years, then whole years, counted on the calendar. Days divided by an
 * average month came out short on the day itself, so a dog was still "23 months old", or a year younger, on its birthday.
 * Born on the 31st or on Feb 29, the day is the month's last where the month has no such day, as addYears has it.
 */
export function dogAge(born: string, today: string): string {
  const [by, bm, bd] = born.split("-").map(Number), [ty, tm, td] = today.split("-").map(Number);
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  const m = Math.max(0, (ty - by) * 12 + (tm - bm) - (td >= Math.min(bd, last) ? 0 : 1));
  return m < 24 ? `${m} month${m === 1 ? "" : "s"} old` : `${Math.floor(m / 12)} years old`;
}

/** Keep in step with WCF_Dog_Heat__c.Signs__c. */
export const HEAT_SIGNS = ["Bleeding", "Swelling", "Male dogs interested", "Acting differently"] as const;
export const HEAT_NOTE_MAX = 500;
/** How far back a heat can be entered. */
export const HEAT_BACK_YEARS = 20;

/** Two weeks, then three weeks, on either side of a day. */
export const NEAR_DAYS = 14;
export const WIDE_DAYS = 21;
/** Days between heats when a dog has no pattern of her own yet: about 7 months. */
export const USUAL_GAP = 213;
/** A gap outside this is a missed mark or a mistake, so it isn't counted in a dog's own pattern. */
const GAP_MIN = 60, GAP_MAX = 600;

export interface Span { day: string; nearFrom: string; nearTo: string; wideFrom: string; wideTo: string }
export const spanAround = (day: string): Span => ({
  day, nearFrom: plusDays(day, -NEAR_DAYS), nearTo: plusDays(day, NEAR_DAYS), wideFrom: plusDays(day, -WIDE_DAYS), wideTo: plusDays(day, WIDE_DAYS),
});

export interface NextHeat {
  span: Span;
  /** The gap it was counted with, and whether it is this dog's own average or the usual one. */
  gap: number;
  own: boolean;
}
/** The next heat, counted from the last one marked. null while none is marked. */
export function nextHeat(days: string[]): NextHeat | null {
  const sorted = [...new Set(days)].sort();
  const last = sorted.at(-1);
  if (!last) return null;
  const gaps = sorted.slice(1).map((d, i) => daysApart(sorted[i], d)).filter((n) => n >= GAP_MIN && n <= GAP_MAX);
  const own = gaps.length > 0;
  const gap = own ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : USUAL_GAP;
  return { span: spanAround(plusDays(last, gap)), gap, own };
}

/** Where a dog is today: in heat (day 1 is the day of the first signs), expected about now, later, or past the estimate with nothing marked. */
export type HeatNow =
  | { state: "none" }
  | { state: "in"; since: string; dayNumber: number; until: string }
  | { state: "soon" | "later" | "past"; next: NextHeat };
export function heatNow(days: string[], today: string): HeatNow {
  const last = [...days].sort().at(-1), next = nextHeat(days);
  if (!last || !next) return { state: "none" };
  const n = daysApart(last, today);
  if (n >= 0 && n <= WIDE_DAYS) return { state: "in", since: last, dayNumber: n + 1, until: plusDays(last, WIDE_DAYS) };
  return { state: today > next.span.wideTo ? "past" : today >= next.span.wideFrom ? "soon" : "later", next };
}

/** What a lab result can be for, offered while typing. Any other name can be typed. */
export const COMMON_TESTS = [
  "Heartworm", "Lyme disease", "Ehrlichia", "Anaplasma", "Giardia", "Roundworm", "Hookworm", "Whipworm", "Brucellosis", "Rabies titer", "Distemper titer", "Parvovirus titer",
  "Complete blood count", "Blood chemistry", "Thyroid (T4)", "Urinalysis", "Hip or elbow X-ray",
];

/** Dog records this page shows, as Salesforce names them. The rest stay on My dog. */
export const PAPER_KINDS = ["Vaccination record", "License or registration", "Lab result", "DNA report", "Travel form"] as const;
export type PaperKind = (typeof PAPER_KINDS)[number];

// ── what a handler sees (GET /api/member/dog-health) ─────────────────────────

export interface MemberHeat { ref: string; on: string; mine: boolean; signs: string[]; note: string | null }
export interface MemberPaper { ref: string; category: PaperKind; date: string | null; dueOn: string | null; dueFor: string | null; fileName: string; tests: LabLine[] }
export interface MemberDogHealth { dogs: { ref: string; name: string; male: boolean; heats: MemberHeat[]; papers: MemberPaper[]; dna: DogDna | null }[] }

/**
 * What names each heat's row and each lab result's row on Health and travel: the same every time the page is read again. The
 * ref can't be it. It is sealed again on each read, and every save answers with the page read again, so an open "Change it"
 * form, or an open list of what a lab result was tested for, closed and lost what was typed when anything else on the page
 * was saved. A heat is named by its day (a dog has one in six weeks) and a paper by what its row shows; rows that nothing
 * sets apart are told apart by their place.
 */
function sameEachRead(names: string[]): string[] {
  const had = new Map<string, number>();
  return names.map((k) => {
    const n = had.get(k) ?? 0;
    had.set(k, n + 1);
    return n ? `${k}${n}` : k;
  });
}
export const heatKeys = (heats: Pick<MemberHeat, "on">[]): string[] => sameEachRead(heats.map((h) => JSON.stringify([h.on])));
export const paperKeys = (papers: Omit<MemberPaper, "ref" | "tests">[]): string[] =>
  sameEachRead(papers.map((p) => JSON.stringify([p.category, p.fileName, p.date, p.dueOn, p.dueFor])));

// ── what staff see (GET /api/dogs, /api/dogs/<id>) ───────────────────────────

export interface DogFacts { id: string; name: string; sex: "Male" | "Female" | null; status: string | null; breed: string | null; bornOn: string | null }
export interface DogRow extends DogFacts { handlerId: string | null; handlerName: string | null; litter: string | null; litterId: string | null; sireId: string | null; damId: string | null; heats: { on: string; seen: boolean }[] }
export interface DogList { dogs: DogRow[]; mayChange: boolean }

export type Kin = "littermate" | "full" | "half";
export const KIN_WORDS: Record<Kin, string> = { littermate: "Littermate", full: "Same parents, another litter", half: "Shares one parent" };
export interface DogParent extends DogFacts { sire: DogFacts | null; dam: DogFacts | null }
export interface DogFamily {
  litter: { name: string; bornOn: string | null } | null;
  sire: DogParent | null;
  dam: DogParent | null;
  siblings: (DogFacts & { kin: Kin })[];
  puppies: (DogFacts & { withId: string | null; withName: string | null })[];
  grandpuppies: DogFacts[];
}
export interface StaffHeat { id: string; on: string; signs: string[]; note: string | null; seen: boolean; byHandler: string | null; byStaff: boolean }
export interface StaffPaper { id: string; category: string; date: string | null; dueOn: string | null; dueFor: string | null; note: string | null; handlerName: string | null; /** The File, opened through the app (documents.ts). */ docId: string | null; fileUrl: string | null; tests: LabLine[] }
export interface DogProfile extends DogFacts {
  /** Opens this dog's photo for this staff member only. null = no photo. */
  photoRef: string | null;
  chip: string | null;
  programId: string | null;
  /** What it was called before a handler renamed it in the app, newest first, with the last day of each name. */
  earlierNames: { name: string; until: string }[];
  handlers: { personId: string; name: string; status: string | null; on: string | null; now: boolean }[];
  heats: StaffHeat[];
  papers: StaffPaper[];
  family: DogFamily;
  /** What its DNA report says, and what its relatives' reports say. */
  dna: DogDna | null;
  familyDna: FamilyDna;
  mayChange: boolean;
}

/** A dog's lab papers with lines typed in, newest first: the Lab results tab (GET /api/dogs/labs). */
export interface DogLabRow { id: string; dogId: string; dogName: string; handlerName: string | null; date: string | null; lines: LabLine[] }
export interface DogLabs { rows: DogLabRow[] }

/** Why Salesforce said no, in plain words. */
export const DOG_NO: Record<string, string> = {
  male_dog: "This dog is male, so there is no heat to mark.",
  already_marked: "A heat is already marked within six weeks of that day.",
  same_dog: "Pick two different dogs.",
  wrong_sex: "The father has to be a male dog and the mother a female.",
  own_family: "That would make a dog its own ancestor. Check who you picked.",
};
export const isDogNo = (code: unknown): code is string => typeof code === "string" && Object.hasOwn(DOG_NO, code);
