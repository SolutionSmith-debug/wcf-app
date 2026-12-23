import type { MyNight } from "./attendance-types";

/**
 * Whether to ask how a session was: once it has ended, and not of someone who missed it, until they finish the
 * make-up. A night with no record is still asked about: nobody is taken as having missed it.
 */
export function askRating(s: { canRate: boolean }, night?: MyNight): boolean {
  return s.canRate && !(night?.state === "missed" && night.makeup?.state !== "done");
}
