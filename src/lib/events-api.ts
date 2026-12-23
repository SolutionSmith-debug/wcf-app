// Event check-in and volunteer hours: the staff pages' calls. Same sign-in and error handling as src/lib/api.ts.
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import type { EventDetail, EventsList, HoursLog, VolunteerMap, VolunteerMatches } from "./events-types";

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await send<T>(path, init);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}

const post = <T,>(path: string, body: unknown) => req<T>(path, { method: "POST", body: JSON.stringify(body) });
const ev = (id: string) => `/api/events/${encodeURIComponent(id)}`;

export interface WalkIn { firstName: string; lastName: string; email: string; phone: string }

export const eventsApi = {
  list: () => req<EventsList>("/api/events"),
  event: (id: string) => req<EventDetail>(ev(id)),
  checkIn: (id: string, contactId: string, method: "Tap" | "Walk-in" = "Tap") => post<EventDetail>(`${ev(id)}/checkin`, { contactId, method }),
  scan: (id: string, code: string) => post<EventDetail>(`${ev(id)}/scan`, { code }),
  undo: (id: string, contactId: string) => post<EventDetail>(`${ev(id)}/undo`, { contactId }),
  checkOut: (id: string, contactId: string) => post<EventDetail>(`${ev(id)}/checkout`, { contactId }),
  setHours: (id: string, contactId: string, hours: number) => post<EventDetail>(`${ev(id)}/hours`, { contactId, hours }),
  hoursAll: (id: string, hours: number) => post<EventDetail>(`${ev(id)}/hours-all`, { hours }),
  walkIn: (id: string, w: WalkIn) => post<EventDetail>(`${ev(id)}/walkin`, { ...w, email: w.email.trim() || null, phone: w.phone.trim() || null }),
  hoursLog: () => req<HoursLog>("/api/volunteers/hours"),
  addHours: (contactId: string, eventId: string, day: string, hours: number) => post<HoursLog>("/api/volunteers/hours", { contactId, eventId, day, hours }),
  map: () => req<VolunteerMap>("/api/volunteers/map"),
  find: (skills: string[], groups: string[], availability: string[], area: string | null = null) => {
    const q = new URLSearchParams();
    if (skills.length) q.set("skills", skills.join(";"));
    if (groups.length) q.set("groups", groups.join(";"));
    if (availability.length) q.set("availability", availability.join(";"));
    if (area) q.set("area", area);
    const s = q.toString();
    return req<VolunteerMatches>(`/api/volunteers${s ? `?${s}` : ""}`);
  },
};

/** Plain words for what went wrong with a check-in or hours change. */
export function eventErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "not_open": return "Check-in for this event is open from the day before it to the day after. Add hours afterwards on the Volunteers page.";
      case "cannot_undo": return "That check-in is more than 12 hours old, so it can't be undone here. Change the hours instead, or fix it in Salesforce.";
      case "not_checked_in": return "This person isn't checked in yet.";
      case "bad_hours": return "Hours must be in quarter hours, from 0.25 to 24 (16 for everyone at once).";
      case "bad_day": return "Pick a day in the last 12 months, not in the future.";
      case "bad_name": return "Type a first and last name.";
      case "bad_email": return "That email address doesn't look right.";
      case "bad_phone": return "Type a mobile number with 10 to 15 digits.";
      case "need_contact": return "Add an email address or a mobile number, so we can find this person again.";
      case "ambiguous": return "That email or number already belongs to someone with a different name. Search for them by name instead, or check the record in Salesforce.";
      case "not_a_pass": return "That isn't a WCF volunteer pass. Find the person by name instead.";
      case "own_record": return "This is your own record. Ask another staff member to check you in or change your hours.";
      case "not_found": return "That event or person wasn't found, or you don't have access to it in Salesforce.";
      case "forbidden": return "Your Salesforce access doesn't include volunteer check-in. Ask an admin to add the WCF Volunteer Staff permission set.";
      case "bad_request": return "Something in that request wasn't right. Refresh and try again.";
    }
  }
  return errorText(e);
}
