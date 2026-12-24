// How many of a training module's slides a handler has opened, so a module goes on where they stopped and its quiz opens
// after the last one (Seth, Dec 23 2026: "You should have to go through the slides"). src/member/slides-kept.ts keeps the count.
// No browser or Worker globals here.

/** What was kept, made safe: module number to a whole number of slides. */
export function cleanSeen(x: unknown): Record<string, number> {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return {};
  return Object.fromEntries(Object.entries(x).filter(([k, v]) => /^\d{1,2}$/.test(k) && Number.isInteger(v) && (v as number) > 0 && (v as number) <= 500));
}

/** The slides they may open: the ones they have seen, or all of them. At least the first, never more than there are. */
export const slidesOpen = (steps: number, seen: number, all: boolean): number => (all ? steps : Math.min(steps, Math.max(1, seen)));

/** A slide asked for in the address (counted from 1), or where they stopped. Someone who has seen them all starts at the first. */
export function startSlide(steps: number, open: number, asked: number): number {
  if (Number.isInteger(asked) && asked >= 1) return Math.min(asked, open) - 1;
  return open >= steps ? 0 : open - 1;
}
