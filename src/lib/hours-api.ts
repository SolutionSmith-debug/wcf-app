// Volunteer hours outside an event: the staff page's calls. Same sign-in and error handling as src/lib/api.ts.
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import { ENTRY_TEXT, NO_MAIL_TEXT, type EntryProblem, type HoursToApprove, type NoMail, type VolunteerHoursPerson, type WorkEntry } from "./volunteer-hours";

async function req<T>(path: string, body?: unknown): Promise<T> {
  try {
    return await send<T>(`/api/volunteer-hours${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}

/** How emailing the volunteer went; null when it wasn't asked for. */
export type Told = "sent" | "outbox" | "failed" | "no_email" | NoMail | null;
export type HoursChanged = HoursToApprove & { told: Told };

export const hoursApi = {
  waiting: () => req<HoursToApprove>(""),
  approve: (id: string, e: WorkEntry, tell: boolean, signature: string) => req<HoursChanged>(`/${encodeURIComponent(id)}/approve`, { ...e, tell, signature }),
  decline: (id: string) => req<HoursChanged>(`/${encodeURIComponent(id)}/decline`, {}),
  add: (contactId: string, e: WorkEntry, tell: boolean, signature: string) => req<HoursChanged>("/add", { contactId, ...e, tell, signature }),
  /** Signs for this person's approved hours that nobody has signed for. Answers with the person as they now stand. */
  sign: (contactId: string, signature: string) => req<VolunteerHoursPerson>("/sign", { contactId, signature }),
  person: (id: string) => req<VolunteerHoursPerson>(`/person/${encodeURIComponent(id)}`),
  makeLink: (contactId: string) => req<{ url: string; until: string }>("/link", { contactId, email: false }),
  emailLink: (contactId: string) => req<{ told: Told }>("/link", { contactId, email: true }),
  certificate: (id: string) => (period: string) => `/api/volunteer-hours/person/${encodeURIComponent(id)}/certificate/${period}.pdf`,
};

export const SIGN_TEXT = "Type your first and last name in the signature.";

export const toldText = (t: Told): string => {
  switch (t) {
    case "sent": return "We emailed them their link.";
    case "outbox": return "The email is held in this app's outbox, because real email is off here.";
    case "failed": return "The email didn't go. Copy their link instead: on the Hours tab, find them and pick Send their link.";
    case "no_email": return "They have no email address on record, so nothing was emailed. Copy their link instead: on the Hours tab, find them and pick Send their link.";
    case "asked": case "record": return `${NO_MAIL_TEXT[t]} Nothing was emailed. To give them their link another way, on the Hours tab, find them and pick Send their link.`;
    case null: return "";
  }
};

export function hoursErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code in ENTRY_TEXT) return ENTRY_TEXT[e.code as EntryProblem];
    switch (e.code) {
      case "bad_signature": return SIGN_TEXT;
      case "not_waiting": return "Someone already decided on these hours, or the volunteer took them back. Refresh the page.";
      case "duplicate": return "These same hours are already on this person's record.";
      case "own_record": return "These are your own hours, so another staff member has to do this.";
      case "not_found": return "That person wasn't found, or you don't have access to them in Salesforce.";
      case "forbidden": return "Only super admins and community relations staff can do this.";
      case "bad_request": return "Something in that request wasn't right. Refresh and try again.";
    }
  }
  return errorText(e);
}
