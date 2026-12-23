// The staff calls for planning an event (worker/event-plan.ts).
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import type { EventPlan, PlanPart, PlanSave } from "./event-plan";

async function call<T>(event: string, path = "", init: RequestInit = {}): Promise<T> {
  try {
    return await send<T>(`/api/event-plan/${encodeURIComponent(event)}${path}`, init);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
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
export const planFileUrl = (event: string, id: string): string => `/api/event-plan/${encodeURIComponent(event)}/file/${encodeURIComponent(id)}`;
export const eventPhotoUrl = (event: string, person: string): string => `/api/event-plan/${encodeURIComponent(event)}/photo/${encodeURIComponent(person)}`;

export const NEED_ROLE = "Event planning needs the \"Event check-in and volunteers\" role. A super admin can give it to you on Staff access.";
export function planErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "seat_taken": return "Someone already has that seat. Pick another number, or leave it blank.";
    case "table_full": return "That table is full. Add seats to it, or pick another table.";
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
