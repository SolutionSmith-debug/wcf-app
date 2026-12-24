import type { TimelineData } from "./tools-types";
import type { PersonTrack, Track } from "./types";

/** Salesforce's intake status, in words. The one list for the person page and the People list. */
const STATUS: Record<string, string> = {
  Interested: "Interest form in, not invited yet", "Intake Invited": "Invited to intake, not done yet", Assessed: "Intake done, not on the class list yet",
  "Awaiting Cohort": "Waiting for a class", Enrolled: "In a class", Completed: "Finished the course", Unresponsive: "Hasn't answered us",
};
/** WCF says "class" (Seth, Dec 23 2026); Salesforce's labels still say cohort. A class's own name is never passed through here. */
export const classWords = (s: string): string => s.replace(/\bcohort\b/g, "class").replace(/\bCohort\b/g, "Class");
export const standingWords = (value: string): string => STATUS[value] ?? classWords(value);

/** track: the program it is about, so it can stand beside that program's steps. */
export interface Fact { label: string; value: string; track: Track | null }
const TRACKS: Record<string, Track> = { Resiliency: "resiliency", "Service dog": "k9" };
/**
 * Where someone stands, said once. The timeline's facts are the stages staff set in Salesforce; when it can't be read, the
 * checklists' own stage stands in, so the page never shows two.
 */
export function standing(timeline: Pick<TimelineData, "current"> | null, tracks: PersonTrack[]): Fact[] {
  if (timeline && timeline.current.length > 0) return timeline.current.map((c) => ({ label: c.label, value: c.label === "Resiliency" ? standingWords(c.value) : c.value, track: TRACKS[c.label] ?? null }));
  return tracks.map((t) => ({ label: t.key === "k9" ? "Service dog" : "Resiliency", value: standingWords(t.current), track: t.key }));
}

/** "4 of 8 steps, next: Course completed". */
export function stepsLine(t: Pick<PersonTrack, "steps">): string {
  const done = t.steps.filter((s) => s.done).length, next = t.steps.find((s) => !s.done);
  return next ? `${done} of ${t.steps.length} steps, next: ${classWords(next.label)}` : `All ${t.steps.length} steps done`;
}
