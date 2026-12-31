// Running a Resiliency class, staff side (Seth, Dec 23 2026: the instructor who holds the meetings "can quickly and easily
// set up the Zoom, edit their uploaded slides for each week, all that"). Shared by the Worker (worker/run-class.ts) and the
// pages. One set of slides a week, used by every class. Salesforce says who may do any of this (the Class planning role)
// and when a class may be started.

export const WEEKS = 7;
export const SLIDES_MAX = 80, DECK_TITLE_MAX = 120, TITLE_MAX = 200, TEXT_MAX = 2000, NOTES_MAX = 6000;
/** The slides of one week as JSON, in characters: what one Salesforce field holds, with room to spare. */
export const DECK_MAX = 120_000;
/** A slide's picture, as the browser redraws it before it is sent. */
export const PICTURE_SIDE = 1600, PICTURE_MAX = 1_500_000;

/**
 * text: one point a line; a line that starts with two spaces sits under the one above. notes: for the presenter only.
 * whole: the picture is the slide, edge to edge (a page of a PDF). Its title and words are then in the picture: they are
 * kept for finding the slide and for a screen reader, and not drawn a second time.
 */
export interface Slide { title: string; text: string; notes: string; picture: string | null; whole: boolean; hidden: boolean }
export interface DeckSave { id: string; on: string | null; by: string | null; slides: number }
export interface Deck { week: number; title: string; version: string | null; savedOn: string | null; by: string | null; slides: Slide[]; earlier: DeckSave[] }
export interface DeckInput { base: string | null; title: string; slides: Slide[] }

/** What a class still needs in Salesforce before Zoom can be set up for it. */
export const ZOOM_NEEDS = ["dates", "weekday", "time", "length"] as const;
export type ZoomNeed = (typeof ZOOM_NEEDS)[number];
/** at: when it starts. opens, closes: when "Start the class" works. All null without a start time. */
export interface ClassNight { week: number; date: string | null; at: string | null; opens: string | null; closes: string | null }
export interface RunClass {
  /** The class can be opened inside the app here (ZOOM_IN_APP). */
  callOpen?: boolean;
  asOf: string; today: string;
  classes: { id: string; name: string; status: string }[];
  cohort: { id: string; name: string; status: string; dayTime: string | null; minutes: number | null } | null;
  /** people: with a place in the class. linked: of those, how many have their own Zoom link. */
  zoom: { meeting: string | null; people: number; linked: number; needs: ZoomNeed[] };
  nights: ClassNight[];
  decks: { week: number; title: string; slides: number; savedOn: string | null }[];
}

/** Tonight's class or the next one, or null when the last one is over. */
export function nextNight(d: RunClass, now: number): ClassNight | null {
  return d.nights.find((n) => (n.closes ? Date.parse(n.closes) > now : n.date !== null && n.date >= d.today)) ?? null;
}
export const canStart = (n: ClassNight, now: number): boolean => !!n.opens && !!n.closes && Date.parse(n.opens) <= now && now < Date.parse(n.closes);

/** "7:00 PM Eastern" */
export function easternTime(iso: string | null): string {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? "" : `${new Date(t).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} Eastern`;
}
/** Zoom writes a meeting number in groups: 912 3456 7890. */
export const meetingNumber = (id: string): string => id.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1 $2 $3");

export const blankSlide = (): Slide => ({ title: "", text: "", notes: "", picture: null, whole: false, hidden: false });
export const shownSlides = (all: Slide[]): Slide[] => all.filter((s) => !s.hidden);

// ── fitting words on a slide ─────────────────────────────────────────────────

export interface Point { text: string; under: boolean }
export const pointsOf = (text: string): Point[] => text.split("\n").filter((l) => l.trim())
  .map((l) => ({ text: l.trim().replace(/^[-\u2022\u2013*]\s+/, ""), under: /^\s{2,}/.test(l) }));

/** Letter sizes, in hundredths of the slide's width. */
const SIZES = [3.6, 2.9, 2.3, 1.8, 1.4];
/** The largest size at which these words fit, and whether even the smallest is too big. */
export function fit(text: string, withPicture: boolean): { size: number; tooMuch: boolean } {
  const width = withPicture ? 42 : 86, height = 36, points = pointsOf(text);
  for (const size of SIZES) {
    const letters = Math.floor(width / (size * 0.52));
    const used = points.reduce((h, p) => h + Math.ceil(p.text.length / (letters - (p.under ? 6 : 2))) * size * 1.35 + size * 0.35, 0);
    if (used <= height) return { size, tooMuch: false };
  }
  return { size: SIZES[SIZES.length - 1], tooMuch: true };
}
