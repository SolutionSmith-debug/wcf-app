// The staff calls for the class dashboard (worker/class-people.ts), and what to say when one doesn't work.
import { ApiError, SIGNED_OUT_EVENT, send } from "./api";
import type { ClassPeople, ClassPersonPage, IntakeAnswers } from "./class-people";
import { classErrorText } from "./class-plan-api";
import type { ScoresData } from "./types";

async function call<T>(path: string): Promise<T> {
  try {
    return await send<T>(`/api/class-people${path}`, {});
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
export const peopleApi = {
  board: (cohort: string | null) => call<ClassPeople>(cohort ? `?cohort=${encodeURIComponent(cohort)}` : ""),
  person: (id: string) => call<ClassPersonPage>(`/person/${encodeURIComponent(id)}`),
  intake: (id: string) => call<ScoresData>(`/intake/${encodeURIComponent(id)}`),
  checkins: (id: string) => call<ScoresData>(`/checkins/${encodeURIComponent(id)}`),
  answers: (id: string) => call<IntakeAnswers>(`/answers/${encodeURIComponent(id)}`),
};
export function peopleErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "own_record": return "This is your own record, so you can't open it here.";
    case "not_found": return "That person or class isn't here any more. This page shows classes that are planned or running, and the people with a place in them.";
    default: return classErrorText(e);
  }
}
