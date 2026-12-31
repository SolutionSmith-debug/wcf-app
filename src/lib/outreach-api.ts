// The staff pages' calls for outreach volunteers (worker/outreach-volunteers.ts).
import { ApiError, errorText, staffSend } from "./api";
import { saveOnce } from "./save-once";
import type { HandOver, OutreachStaffList, OutreachVolunteer, TaskInput } from "./volunteer-outreach";

const BASE = "/api/outreach-volunteers";
const post = <T>(path: string, body: Record<string, unknown>, key?: string) => staffSend<T>(`${BASE}${path}`, { method: "POST", body: JSON.stringify(body), ...(key ? { headers: { "X-WCF-Save": key } } : {}) });
const at = (id: string) => encodeURIComponent(id);

export const outreachApi = {
  all: () => staffSend<OutreachStaffList>(BASE),
  one: (id: string) => staffSend<OutreachVolunteer>(`${BASE}/person/${at(id)}`),
  add: (id: string) => post<OutreachVolunteer>("/add", { id }),
  end: (id: string) => post<OutreachVolunteer>("/end", { id }),
  task: (id: string, t: TaskInput) => { const v = { id, ...t }; return saveOnce("outreach-task", v, (key) => post<OutreachVolunteer>("/task", v, key)); },
  takeBack: (task: string) => post<OutreachVolunteer>("/takeback", { task }),
  handled: (record: string) => post<OutreachVolunteer>("/handled", { record }),
  /** Who has an inquiry, or who it could go to. id: the follow-up. */
  whoHas: (id: string) => staffSend<HandOver>(`${BASE}/hand/${at(id)}`),
  hand: (outreach: string, id: string, details: string | null, due: string | null) => { const v = { outreach, id, details, due }; return saveOnce(`outreach-hand:${outreach}`, v, (key) => post<HandOver>("/hand", v, key)); },
};

export function outreachStaffError(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "forbidden": return "Outreach volunteers are looked after by super admins and community relations.";
    case "not_named": return "They aren’t an outreach volunteer any more. Refresh the page to see where things stand.";
    case "with_volunteer": return "A volunteer has this one already. Close this and open it again to see who.";
    case "stays": return "This one stays with staff.";
    case "task_gone": return "That task is finished or was taken back already. Refresh the page to see where things stand.";
    default: return errorText(e);
  }
}
