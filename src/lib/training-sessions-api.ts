// The trainers' calls for one-on-one sessions (worker/training-sessions-staff.ts).
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import type { SessionNotes, SessionPlan, SessionTold, StaffSessionDetail, StaffSessionSaved, StaffSessions } from "./training-sessions";

async function call<T>(path: string, body?: unknown): Promise<T> {
  try {
    return await send<T>(`/api/training-sessions${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
export const sessionsApi = {
  list: () => call<StaffSessions>(""),
  one: (id: string) => call<StaffSessionDetail>(`/${encodeURIComponent(id)}`),
  schedule: (id: string, v: SessionPlan) => call<StaffSessionSaved>(`/${encodeURIComponent(id)}/schedule`, v),
  notes: (id: string, v: SessionNotes) => call<StaffSessionSaved>(`/${encodeURIComponent(id)}/notes`, v),
  cancel: (id: string, rev: string) => call<StaffSessionSaved>(`/${encodeURIComponent(id)}/cancel`, { rev }),
};

export function sessionErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "changed": return "Someone changed this session since you opened it, so nothing was saved. Copy anything you typed, refresh the page and try again.";
    case "session_closed": return "This session was called off, so it can't be changed. Refresh the page.";
    case "not_yet": return "The session hasn't started yet. Save a draft now, and share the notes after it.";
    case "already_shared": return "The notes for this session are already with the handler, so its time can't be changed.";
    case "bad_time": return "Pick a day and time that is still ahead.";
    case "bad_link": return "That isn't a link that joins a Zoom meeting. Copy the link from the invitation. It has /j/ in it. A link that starts the meeting (/s/) would make the handler the host.";
    case "bad_trainer": return "That person can't take a session. They need the Handler training role.";
    case "no_notes": return "Write at least one part of the handler's notes first.";
    case "forbidden": return "This page needs the \"Handler training\" role. A super admin can give it to you on Staff access.";
    case "not_found": return "That session isn't there, or it is about you. Another trainer has to do this one.";
    default: return errorText(e);
  }
}
/** What to say about the handler's email. */
export function toldText(told: SessionTold): string {
  switch (told) {
    case "sent": return " We emailed the handler.";
    case "held": return " The email is held, because email isn't switched on here.";
    case "failed": return " The email to the handler didn't go out. They'll still see it in their account, so let them know.";
    case "none": return " No email went out: WCF has no address for them, or they asked for no email. Let them know another way.";
    default: return "";
  }
}
