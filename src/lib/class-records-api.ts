// The page's calls for class records (worker/class-records.ts), and what to say when one is refused.
import { ApiError, errorText, staffSend } from "./api";
import type { Night, RecordDetail, RecordInput, RecordsBoard, RecordsSummary } from "./class-records";
import { saveOnce } from "./save-once";

const BASE = "/api/class-records";
const post = (path: string, body: unknown, key?: string) =>
  staffSend<RecordDetail>(`${BASE}${path}`, { method: "POST", body: JSON.stringify(body), ...(key ? { headers: { "X-WCF-Save": key } } : {}) });
const step = (id: string, what: string, body: unknown) => post(`/${encodeURIComponent(id)}/${what}`, body);

export const recordsApi = {
  board: (cohort: string | null) => staffSend<RecordsBoard>(`${BASE}${cohort ? `?cohort=${encodeURIComponent(cohort)}` : ""}`),
  summary: (cohort: string) => staffSend<RecordsSummary>(`${BASE}/summary?cohort=${encodeURIComponent(cohort)}`),
  one: (cohort: string, n: Pick<Night, "week" | "again">) => staffSend<RecordDetail>(`${BASE}/one?cohort=${encodeURIComponent(cohort)}&week=${n.week}${n.again ? `&again=${n.again}` : ""}`),
  file: (cohort: string, n: Pick<Night, "week" | "again">, r: RecordInput) => {
    const body = { cohort, week: n.week, again: n.again, ...r };
    return saveOnce(`class-record:${cohort}:${n.week}:${n.again}`, body, (key) => post("", body, key));
  },
  change: (id: string, seen: string, why: string, r: RecordInput) => step(id, "change", { seen, why, ...r }),
  check: (id: string, seen: string, which: "count" | "review", name: string, note: string | null) => step(id, "check", { seen, step: which, name, note }),
  back: (id: string, seen: string, name: string, fix: string) => step(id, "back", { seen, name, fix }),
};

export function recordErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "forbidden": return "Class records are for staff who run classes, and checking them is for the Class planning role. A super admin can give you that role on Staff access.";
    case "salesforce_unavailable": return e instanceof ApiError && e.unsure ? "Salesforce didn't answer, so this may or may not be saved. Refresh the page and look before you save again." : errorText(e);
    case "names_someone": return "This has the name of someone in the class in it. Take the name out. What you want to say about one person goes in Class notes.";
    case "exists": return "Someone already filed a record for this class. Refresh the page to see it.";
    case "not_yet": return "This class hasn't happened yet.";
    case "not_needed": return "This class was held, so there is no other one to record.";
    case "no_slides": return "There were no saved slides in the app for this week on that day. Take the tick off, and say under Other materials what you used.";
    case "changed": return "This record changed after you opened it. Refresh the page and look at what's there now.";
    case "no_change": return "Nothing is different from what the record says now.";
    case "held_again": return "Another class was held in place of this one, so it can't be changed to held.";
    case "not_now": return "Someone got to this first. Refresh the page.";
    case "yours": return "You filed or changed this record, so someone else has to check it.";
    case "same_person": return "You checked the attendance, so someone else has to do the review.";
    case "note_needed": return "The numbers aren't the same as in the app's attendance. Say where the right ones come from.";
    case "bad_date": return "Check the day the class was held. It can't be in the future.";
    case "bad_times": return "Check the times: the class has to end after it started, and the teaching can't be longer than the class.";
    case "bad_count": return "More people were there than were expected. Check both numbers.";
    case "say_why": return "Say why, under Anything out of the ordinary.";
    case "no_name": return "Type your own first and last name.";
    case "not_found": return "This class night isn't there any more, or it was never held again.";
    default: return errorText(e);
  }
}
