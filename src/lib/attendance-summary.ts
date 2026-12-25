// What the "So far" column of the attendance table says about one person (the Resiliency page). No browser globals here.
import type { AttendanceCell, AttendancePerson } from "./attendance-types";

/** A night they missed or joined only part of, with a make-up they can still do: it waits for the recording, or it is open and not yet due. */
const canStillMakeUp = (c: AttendanceCell): boolean =>
  (c.state === "absent" || c.state === "partial") && (c.makeup?.state === "waiting" || c.makeup?.state === "open");

export function soFar(p: AttendancePerson): string {
  if (p.status === "Withdrawn") return `Left the class after attending ${p.attended}`;
  const parts = [`${p.attended} attended`];
  if (p.madeUp) parts.push(`${p.madeUp} made up`);
  // "Still to make up" is only for a make-up that can still be done. Week 7 has none, and one that is past due, excused or closed
  // can't be done any more: the member's own page says it is closed. Those nights are "not made up".
  const still = Math.min(p.missed, p.cells.filter(canStillMakeUp).length);
  if (still) parts.push(`${still} still to make up`);
  if (p.missed > still) parts.push(`${p.missed - still} not made up`);
  if (p.unknown) parts.push(`${p.unknown} no data`);
  return parts.join(" · ");
}
