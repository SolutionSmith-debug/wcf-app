// The page's calls for State registrations (worker/registrations.ts).
import { ApiError, errorText, staffSend } from "./api";
import type { FilingSave, RegistrationDetail, RegistrationList, RegistrationSave } from "./registrations";
import { saveOnce } from "./save-once";

const BASE = "/api/registrations";
const at = (id: string) => `${BASE}/${encodeURIComponent(id)}`;
const post = (path: string, body: unknown, key?: string) =>
  staffSend<RegistrationDetail>(path, { method: "POST", body: JSON.stringify(body), ...(key ? { headers: { "X-WCF-Save": key } } : {}) });

export const regApi = {
  list: () => staffSend<RegistrationList>(BASE),
  one: (id: string) => staffSend<RegistrationDetail>(at(id)),
  save: (s: RegistrationSave) => saveOnce(`registration:${s.id ?? "new"}`, s, (key) => post(BASE, s, key)),
  filed: (id: string, f: FilingSave) => saveOnce(`registration-filed:${id}`, f, (key) => post(`${at(id)}/filed`, f, key)),
  unfile: (id: string, filing: string) => post(`${at(id)}/unfile`, { filing }),
};

export function regErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "forbidden": return "State registrations are for super admins. A super admin can give you that role on Staff access.";
    case "salesforce_unavailable": return e instanceof ApiError && e.unsure ? "Salesforce didn't answer, so this may or may not be saved. Refresh the page and look before you save again." : errorText(e);
    case "reg_exists": return "That place is already on the list. Open it there.";
    case "reg_changed": return "This record changed after you opened it. Refresh the page, look at what's there now, then make your change again.";
    case "next_due": return "Give the next due date. It has to be after the day it was filed, or nobody is reminded next time.";
    case "bad_date": return "Check the dates. The day it was filed can't be in the future.";
    case "no_logins": return "That looks like a user name or password. Take it out: sign-in details never go here.";
    case "not_found": return "This place isn't on the list any more.";
    default: return errorText(e);
  }
}
