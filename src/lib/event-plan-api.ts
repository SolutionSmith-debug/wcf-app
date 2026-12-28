// The staff calls for planning an event (worker/event-plan.ts).
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import type { CheckPage, CheckRow, CheckSave } from "./event-checklist";
import type { EventPlan, LargeDetails, LargeEvent, LargeList, LargeRemove, LargeSave, PlanPart, PlanSave } from "./event-plan";

async function ask<T>(url: string, init: RequestInit = {}): Promise<T> {
  try {
    return await send<T>(url, init);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
const call = <T,>(event: string, path = "", init?: RequestInit) => ask<T>(`/api/event-plan/${encodeURIComponent(event)}${path}`, init);
const post = (event: string, path: string, body: unknown) => call<EventPlan>(event, path, { method: "POST", body: JSON.stringify(body) });

export const planApi = {
  plan: (event: string) => call<EventPlan>(event),
  save: (event: string, s: PlanSave) => post(event, "/save", s),
  remove: (event: string, what: PlanPart, id: string) => post(event, "/remove", { what, id }),
  /** The file itself is the body. cost: the cost it's the receipt for; without it, a picture of the event. */
  addFile: (event: string, f: Blob, name: string, cost?: string) =>
    call<EventPlan>(event, `/file?${new URLSearchParams({ name, ...(cost ? { cost } : {}) })}`, { method: "POST", body: f, headers: { "Content-Type": "application/octet-stream" } }),
  photos: (event: string) => call<{ people: string[] }>(event, "/photos"),
};
const large = <T,>(path: string, body?: unknown) => ask<T>(`/api/large-events${path}`, body === undefined ? undefined : { method: "POST", body: JSON.stringify(body) });
const one = (id: string) => `/${encodeURIComponent(id)}`;
export const largeApi = {
  list: () => large<LargeList>(""),
  one: (id: string) => large<LargeEvent>(one(id)),
  add: (d: LargeDetails) => large<LargeEvent>("", d),
  save: (id: string, s: LargeSave) => large<LargeEvent>(`${one(id)}/save`, s),
  remove: (id: string, what: Exclude<LargeRemove, "large">, row: string) => large<LargeEvent>(`${one(id)}/remove`, { what, id: row }),
  /** Only one with nothing in it: Salesforce refuses the rest. */
  drop: (id: string) => large<LargeList>(`${one(id)}/remove`, { what: "large" }),
  addFile: (id: string, f: Blob, name: string, cost?: string) =>
    ask<LargeEvent>(`/api/large-events${one(id)}/file?${new URLSearchParams({ name, ...(cost ? { cost } : {}) })}`, { method: "POST", body: f, headers: { "Content-Type": "application/octet-stream" } }),
};
const checks = (id: string) => `/api/event-checklist/${encodeURIComponent(id)}`;
/** The checklist on a large event (worker/event-checklist.ts). Each change answers with every row again. */
export const checkApi = {
  page: (id: string) => ask<CheckPage>(checks(id)),
  save: (id: string, s: CheckSave) => ask<{ rows: CheckRow[] }>(`${checks(id)}/save`, { method: "POST", body: JSON.stringify(s) }),
  /** Only an open question can be taken off. */
  remove: (id: string, key: string) => ask<{ rows: CheckRow[] }>(`${checks(id)}/remove`, { method: "POST", body: JSON.stringify({ what: "decision", key }) }),
};
export const largeFileUrl = (id: string, f: string): string => `/api/large-events/${encodeURIComponent(id)}/file/${encodeURIComponent(f)}`;
export const planFileUrl = (event: string, id: string): string => `/api/event-plan/${encodeURIComponent(event)}/file/${encodeURIComponent(id)}`;
export const eventPhotoUrl = (event: string, person: string): string => `/api/event-plan/${encodeURIComponent(event)}/photo/${encodeURIComponent(person)}`;

export const NEED_ROLE = "Event planning needs the \"Event check-in and volunteers\" role. A super admin can give it to you on Staff access.";
export function planErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "seat_taken": return "Someone already has that seat. Pick another number, or leave it blank.";
    case "table_full": return "That table has more guests than seats, or is full. Give it more seats, or move someone to another table.";
    case "bad_seat": return "That seat number is higher than the table has. Pick a table first, then a seat on it.";
    case "bad_seats": return "Seats can be 1 to 100, or blank.";
    case "bad_phone": return "Add a phone number with digits, like (555) 010-0123.";
    case "bad_amount": return "Give an amount above zero, in dollars and cents.";
    case "bad_on": return "Pick the day it was paid: today or earlier, up to five years back.";
    case "bad_category": return "Pick what kind of cost it is.";
    case "bad_job": return "Say what it's for.";
    case "bad_name": return "Give a name, up to 80 characters.";
    case "bad_item": return "Say what it was, in up to 120 characters.";
    case "bad_headline": case "bad_bio": case "bad_notes": case "bad_note": case "bad_vendor": return "That's too long. Shorten it and try again.";
    case "bad_start": return "Pick the first day, within three years of today.";
    case "bad_end": return "Pick a last day on or after the first, no more than a month later.";
    case "no_checklist": return "WCF's event checklist isn't in this Salesforce yet. A Salesforce administrator adds it.";
    case "needs_words": return "Say what shows it's done, or why it isn't needed. An item can't be marked without it.";
    case "needs_person": return "Name who decided, and the day.";
    case "needs_note": return "Say what was decided, or what has to happen first.";
    case "item_blocked": return "Something here is blocked, so this can't be a go. Clear it first, or record a hold. A blocked safety or legal item can only be a hold.";
    case "bad_status": return "Pick one of the choices.";
    case "bad_person": case "bad_backup": return "That name is too long. Use up to 80 characters.";
    case "bad_words": return "That's too long. Use up to 1,000 characters.";
    case "bad_target": case "bad_current": return "That's too long. Use up to 80 characters.";
    case "bad_due": return "Pick a day within three years of the event.";
    case "bad_day": return "Pick the day: today or earlier.";
    case "bad_place": return "That place is too long. Shorten it and try again.";
    case "in_another": return "That event is already part of another large event. Take it out there first.";
    case "too_many": return "A large event can hold up to 30 events.";
    case "not_empty": return "This can't be deleted. Take out any events and pictures first. If anything on the checklist was marked or decided, or a cost or money was ever added, WCF keeps it on record, even after it's removed from the page.";
    case "not_large": return "Tables and plans are for events in a large event. Add this event to one first.";
    case "they_said_no": return "They chose to keep their card private in the app, so only they can change that.";
    case "no_card": return "WCF only has this guest's name, so nothing about them shows to other guests.";
    case "not_open": return "The door list opens the day before the event and closes the day after.";
    case "use_checkin": return "This is a volunteer event. Check people in on its Check-in tab, so their hours are kept too.";
    case "bad_file": return "That file type can't be added. Use a photo (JPG, PNG or HEIC) or a PDF. Event pictures have to be photos this browser can open.";
    case "too_big": return "That file is too big. Use one under 4.5 MB.";
    case "no_file": return "That file is empty. Pick another one.";
    case "forbidden": return NEED_ROLE;
    case "not_found": return "That isn't there any more. Refresh the page.";
    default: return errorText(e);
  }
}
