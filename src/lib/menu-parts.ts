// The Team Room keeps the Resiliency program and the service dog program apart (Seth, Dec 31 2026: "we need to split the resiliency
// program tabs and the dog program tabs"): each has its own group in the menu. A page both of them use opens one program's part at a
// time, with a line of its own in each group. The Resiliency part keeps the page's own name, so a pin someone already has still works.

import { docTabsFor } from "./documents";
import type { Route } from "./router";
import type { TrackKey } from "./tracks";

export type Program = "class" | "dogs";
/** The program a shared page opens on when its address doesn't say: canine operations has the dogs' part only. */
export const programOf = (asked: Program | null, track: TrackKey | null): Program => asked ?? (track === "k9" ? "dogs" : "class");

/** The lines that open one part of a page, with the title that part has. */
export const PART_TITLE = {
  dogDropoff: "Where applicants drop off", dogQuestions: "Handler questions",
  documents: "Resiliency documents", dogDocuments: "Dog documents", communityDocuments: "Community documents",
} as const;
type Part = keyof typeof PART_TITLE;
const titled = (id: string): id is Part => Object.hasOwn(PART_TITLE, id);

/** The menu line a page belongs to: the page's name, or the part of it that is open. */
export function menuLine(r: Route, track: TrackKey | null): string {
  if (r.name === "dropoff") return programOf(r.program, track) === "dogs" ? "dogDropoff" : r.name;
  if (r.name === "workbook") return programOf(r.side, track) === "dogs" ? "dogQuestions" : r.name;
  if (r.name !== "documents") return r.name;
  const tab = r.tab ?? docTabsFor(track)[0];
  return tab === "community" ? "communityDocuments" : tab === "resiliency" ? r.name : "dogDocuments";
}
/** The title of the part that is open. Null: the page isn't in parts, or the page's own title says it. */
export const partTitle = (r: Route, track: TrackKey | null): string | null => { const id = menuLine(r, track); return titled(id) ? PART_TITLE[id] : null; };
