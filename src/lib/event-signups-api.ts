// The staff calls for event sign-ups and notes (worker/event-signups.ts).
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import type { NoteInput, PersonSignups, SignupEvent, SignupEvents, TrackedPeople } from "./event-signups";

async function call<T>(path: string, body?: unknown): Promise<T> {
  try {
    return await send<T>(`/api/event-signups${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}

export const signupsApi = {
  events: () => call<SignupEvents>(""),
  event: (id: string) => call<SignupEvent>(`/event/${encodeURIComponent(id)}`),
  people: (q: string, type: string | null) => call<TrackedPeople>("/people", { q, type }),
  person: (id: string) => call<PersonSignups>(`/person/${encodeURIComponent(id)}`),
  addNote: (n: NoteInput) => call<PersonSignups>("/notes", n),
  removeNote: (id: string) => call<PersonSignups>(`/notes/${encodeURIComponent(id)}/remove`, {}),
};

export function signupsErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "own_record": return "This is your own record. Notes about you are for other event staff, so they don't show here.";
    case "empty": return "Pick how it went, pick a kind of event, or write a note first.";
    case "not_on_event": return "That person isn't on that event's list any more. Refresh the page.";
    case "bad_rating": case "bad_type": return "The choices changed in Salesforce. Refresh the page and pick again.";
    case "bad_text": return "That note is too long. Keep it to 1,000 characters.";
    case "forbidden": return "Event sign-ups need the \"Event check-in and volunteers\" role. A super admin can give it to you on Staff access.";
    case "not_found": return "That isn't there any more, or you don't have access to it in Salesforce.";
    default: return errorText(e);
  }
}
