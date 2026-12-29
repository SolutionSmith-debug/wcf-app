// The staff calls for planning classes: next class, facilitators' notes and time on forms (worker/next-class.ts, class-notes.ts, form-time.ts).
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import type { ClassNoteInput, ClassNotes, FormTimes, MissRule, MissedBoard, NextClass, SeatChange } from "./class-plan";

async function call<T>(path: string, body?: unknown): Promise<T> {
  try {
    return await send<T>(`/api${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}

export const classApi = {
  next: (id: string | null) => call<NextClass>(`/next-class${id ? `?id=${encodeURIComponent(id)}` : ""}`),
  change: (v: SeatChange) => call<NextClass>("/next-class/change", v),
  confirm: (offer: string) => call<NextClass>("/next-class/confirm", { offer }),
  missed: () => call<MissedBoard>("/next-class/missed"),
  keep: (enrollment: string, keep: boolean) => call<MissedBoard>("/next-class/keep", { enrollment, keep }),
  roll: (enrollment: string) => call<MissedBoard>("/next-class/roll", { enrollment }),
  rule: (r: MissRule) => call<MissedBoard>("/next-class/rule", r),
  notes: (cohort: string) => call<ClassNotes>(`/class-notes/${encodeURIComponent(cohort)}`),
  addNote: ({ cohort, ...n }: ClassNoteInput) => call<ClassNotes>(`/class-notes/${encodeURIComponent(cohort)}`, n),
  removeNote: (cohort: string, note: string) => call<ClassNotes>(`/class-notes/${encodeURIComponent(cohort)}/remove`, { note }),
  times: () => call<FormTimes>("/form-time"),
};

export function classErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "needs_reason": return "Someone who can make this class has waited longer. Say why this person goes first, then save again.";
    case "full": return "This class is full. Pick someone to take out first.";
    case "not_offering": return "This class isn't offering seats yet. That is switched on for the class in Salesforce, under Seat Assignment.";
    case "not_available": return "That person can't be offered a seat right now: they may already have a class, or WCF isn't waiting to place them. Refresh the page.";
    case "changed": return "Someone changed this list since you opened it, so nothing was saved. Refresh the page and try again.";
    case "own_record": return "This is your own record. Another member of staff has to do this.";
    case "empty": return "Pick how they took part, or write a note first.";
    case "forbidden": return "This page is for staff who run classes (the \"Class planning\" role or the Class facilitator track). A super admin can give it to you on Staff access.";
    case "not_found": return "That isn't there any more, or you don't have access to it in Salesforce.";
    default: return errorText(e);
  }
}
