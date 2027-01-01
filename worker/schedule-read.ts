// Reading hours, parts of the week and meetings out of what Salesforce answers, each checked by itself: for the Team Room
// (schedules.ts, bookings.ts), the member's side (member-booking.ts) and WCF's Google calendar (google-calendar.ts).

import { BOOKING_MAX, GOOD_TIMES, type Hours } from "../src/lib/booking";
import { SCHEDULE_MAX, datesOf, heldOn, isRepeats, type Meeting } from "../src/lib/schedule";
import { isSampleId, isSfId } from "./guard";
import { line, list, ymd } from "./member-events";

type Raw = Record<string, unknown>;
export const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

export const hoursOf = (x: unknown): Hours[] => list(x).slice(0, BOOKING_MAX.windows).flatMap((h) => {
  const { day, from, to } = h;
  return typeof day === "number" && Number.isInteger(day) && day >= 1 && day <= 7 && typeof from === "string" && typeof to === "string" && CLOCK.test(from) && CLOCK.test(to) ? [{ day, from, to }] : [];
});
export const goodOf = (x: unknown): string[] => (Array.isArray(x) ? GOOD_TIMES.filter((t) => x.includes(t)) : []);

export type MeetingTimes = Pick<Meeting, "id" | "title" | "day" | "start" | "minutes" | "repeats" | "until" | "place" | "skips">;
/** What, when and where of a meeting, or null. */
export function meetingTimes(o: Raw): MeetingTimes | null {
  const { id, start, minutes, repeats } = o, title = line(o.title, SCHEDULE_MAX.title), day = ymd(o.day);
  if (typeof id !== "string" || !(isSfId(id) || isSampleId(id)) || !title || !day || typeof start !== "string" || !CLOCK.test(start) || typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 5 || minutes > SCHEDULE_MAX.minutes || !isRepeats(repeats)) return null;
  return { id, title, day, start, minutes, repeats, until: ymd(o.until), place: line(o.place, SCHEDULE_MAX.place) || null, skips: (Array.isArray(o.skips) ? o.skips : []).flatMap((d) => ymd(d) ?? []) };
}
/** Each day meetings of everyone fall on, as WCF's Google calendar takes them: what, when and where. */
export const meetingLines = (x: unknown, from: string, to: string): Raw[] => list(x).slice(0, 200).flatMap((o) => {
  const m = meetingTimes(o);
  return m ? datesOf(m, from, to).map((day) => ({ key: `meeting.${m.id}.${day.replaceAll("-", "")}`, source: "meeting", id: m.id, title: m.title, place: m.place, ...heldOn(m, day) })) : [];
});
