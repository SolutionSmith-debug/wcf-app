// The Calendar page's calls: what members booked (worker/bookings.ts) and WCF's Google calendar (worker/google-calendar.ts).
import { ApiError, errorText, staffSend } from "./api";
import type { BookingSetup, BookingStatus, BookingTold, BookingTrack, CalendarData, ClosedSaved, GoogleEvent, GoogleEventForm, GoogleEvents, GoogleSetup, KindForm, StaffBookings, StaffBookingSaved } from "./booking";
import { fromEtInput } from "./format";
import { saveOnce } from "./save-once";

const BASE = "/api/bookings", GOOGLE = "/api/google-calendar";
const post = <T,>(path: string, body: unknown, headers?: Record<string, string>) => staffSend<T>(path, { method: "POST", body: JSON.stringify(body), ...(headers ? { headers } : {}) });
const one = (id: string) => encodeURIComponent(id);

export const bookingsApi = {
  calendar: (from: string, to: string) => staffSend<CalendarData>(`${BASE}/calendar/${from}/${to}`),
  list: () => staffSend<StaffBookings>(BASE),
  setup: () => staffSend<BookingSetup>(`${BASE}/setup`),
  /** id and rev: null for a new one. rev: what the page last saw, so nobody writes over someone else's change. */
  kind: (id: string | null, rev: string | null, f: KindForm) => post<BookingSetup>(`${BASE}/kind`, { id, rev, ...f }),
  close: (v: { startsAt: string; endsAt: string; track: BookingTrack | null; reason: string }) => post<ClosedSaved>(`${BASE}/close`, v),
  reopen: (id: string) => post<BookingSetup>(`${BASE}/reopen`, { id }),
  settle: (id: string, was: BookingStatus, status: "Done" | "Missed") => post<StaffBookingSaved>(`${BASE}/${one(id)}/settle`, { was, status }),
  move: (id: string, was: string, startsAt: string) => post<StaffBookingSaved>(`${BASE}/${one(id)}/move`, { was, startsAt }),
  cancel: (id: string) => post<StaffBookingSaved>(`${BASE}/${one(id)}/cancel`, {}),
};
export const googleApi = {
  events: (from: string, to: string) => staffSend<GoogleEvents>(`${GOOGLE}/events/${from}/${to}`),
  add: (f: GoogleEventForm) => saveOnce("google-event", f, (key) => post<{ event: GoogleEvent }>(`${GOOGLE}/events/add`, f, { "X-WCF-Save": key })),
  change: (e: GoogleEvent, f: GoogleEventForm) => post<{ event: GoogleEvent }>(`${GOOGLE}/events/${one(e.id)}/change`, { ...f, etag: e.etag }),
  remove: (e: GoogleEvent) => post<{ event: null }>(`${GOOGLE}/events/${one(e.id)}/remove`, { etag: e.etag }),
  setup: () => staffSend<GoogleSetup>(`${GOOGLE}/setup/state`),
  connect: () => post<{ url: string }>(`${GOOGLE}/setup/connect`, {}),
  disconnect: () => post<{ ok: true }>(`${GOOGLE}/setup/disconnect`, {}),
};

/** Eastern wall time from a form, as both sides send a moment: to the minute, in UTC. "" when it isn't a full date and time. */
export const momentIn = (local: string): string => fromEtInput(local)?.replace(/\.000Z$/, "Z") ?? "";

export function calendarError(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "forbidden": return "Your access doesn’t include this part of the calendar.";
    case "changed": return "Someone else changed this just now. Refresh the page to see where it stands.";
    case "not_yet": return "This one isn’t over yet.";
    case "taken": return "There is already a booking at that time. Pick another one.";
    case "bad_time": return "Check the days and times: the end has to come after the start, and it can’t be over already.";
    case "bad_link": return "Paste the link people join with, from Zoom’s invitation. A link that starts the meeting as host isn’t taken.";
    case "bad_hours": return "Check the open hours: each row needs a day, a start and an end with room for one booking, and rows can’t cross.";
    case "same_name": return "There is already a kind of booking with that name.";
    case "not_found": return "This one isn’t in Salesforce any more. Refresh the page.";
    case "event_gone": return "This one isn’t on the Google calendar any more. Refresh the page.";
    case "calendar_off": return "WCF’s Google calendar isn’t connected right now, so nothing was changed.";
    case "calendar_down": return "Google didn’t answer, so this may or may not have saved. Refresh the page and look before you try again.";
    case "not_set_up": return "Google isn’t set up for this app yet.";
    default: return errorText(e);
  }
}

/** What to do next after WCF moved or cancelled someone's booking. */
export function toldText(told: BookingTold): string {
  switch (told) {
    case "sent": return " They got an email about it.";
    case "off": return " The app doesn’t email people about bookings yet, so call them.";
    case "held": return " The app’s emails are being held here, so call them.";
    case "failed": return " The email to them didn’t go out, so call them.";
    case "none": return " There is no email address WCF may write to, so call them.";
    default: return "";
  }
}
