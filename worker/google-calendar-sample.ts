// Made-up things on a made-up Google calendar, for local development (DEV_MOCK=1, localhost only).

import type { GoogleEvent, GoogleEventForm, GoogleSetup } from "../src/lib/booking";
import { addDays, fromEtInput, todayEt } from "../src/lib/format";

let events: GoogleEvent[] | null = null, version = 100, connected = true;
/** Connected from the start here, and Disconnect and Connect work, so every state of the page can be seen. */
export const sampleSetup = (to?: boolean): GoogleSetup => {
  connected = to ?? connected;
  return connected ? { state: "ok", account: "calendar@example.org", syncedAt: new Date(Date.now() - 20 * 60_000).toISOString(), url: "https://calendar.google.com/calendar/r" } : { state: "ready", account: null, syncedAt: null, url: null };
};
const tag = () => `"${++version}"`;
const at = (day: string, hm: string): string => new Date(fromEtInput(`${day}T${hm}`) ?? 0).toISOString().replace(".000Z", "Z");
function store(): GoogleEvent[] {
  const t = todayEt(), blank = { place: null, notes: null, repeats: false, url: null, lastDay: null };
  // The calendar opens on this week, Sunday to Saturday: on a Saturday tomorrow is already the next one, and the week would show nothing from Google.
  const soon = new Date(`${t}T12:00:00Z`).getUTCDay() === 6 ? t : addDays(t, 1);
  return (events ??= [
    { ...blank, id: "sampleevent1", etag: tag(), title: "Staff meeting", day: soon, startsAt: at(soon, "10:00"), endsAt: at(soon, "11:00"), place: "Office", notes: "Bring the January list." },
    { ...blank, id: "sampleevent2_20270104T150000Z", etag: tag(), title: "Weekly check of the van", day: addDays(t, 3), startsAt: at(addDays(t, 3), "09:00"), endsAt: at(addDays(t, 3), "09:30"), repeats: true, url: "https://calendar.google.com/calendar/event?eid=sample" },
    { ...blank, id: "sampleevent3", etag: tag(), title: "Conference in Orlando", day: addDays(t, 10), lastDay: addDays(t, 12), startsAt: null, endsAt: null },
  ]);
}
const from = (id: string, f: GoogleEventForm): GoogleEvent => ({
  id, etag: tag(), title: f.title, day: f.allDay ? f.day : new Date(f.startsAt).toLocaleDateString("en-CA", { timeZone: "America/New_York" }), lastDay: f.allDay && f.lastDay > f.day ? f.lastDay : null,
  startsAt: f.allDay ? null : f.startsAt, endsAt: f.allDay ? null : f.endsAt, place: f.place || null, notes: f.notes || null, repeats: false, url: null,
});
export const sampleEvents = (): GoogleEvent[] => store().map((e) => ({ ...e }));
export function sampleAdd(id: string, f: GoogleEventForm): GoogleEvent {
  const had = store().find((e) => e.id === id);
  if (had) return had;
  const e = from(id, f);
  store().push(e);
  return e;
}
const find = (id: string, etag: string, no: (code: "gone" | "changed") => Error): GoogleEvent => {
  const e = store().find((x) => x.id === id && !x.repeats);
  if (!e) throw no("gone");
  if (e.etag !== etag) throw no("changed");
  return e;
};
export function sampleChange(id: string, etag: string, f: GoogleEventForm, no: (code: "gone" | "changed") => Error): GoogleEvent {
  return Object.assign(find(id, etag, no), from(id, f));
}
export function sampleRemove(id: string, etag: string, no: (code: "gone" | "changed") => Error): null {
  const e = find(id, etag, no);
  events = store().filter((x) => x !== e);
  return null;
}
