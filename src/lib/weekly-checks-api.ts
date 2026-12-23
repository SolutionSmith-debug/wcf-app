import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import { REFUSALS, isRefusal, type PersonTries, type QuestionDraft, type StaffQuestion, type StaffQuestions, type StaffScores, type StaffWeek } from "./weekly-checks";

async function call<T>(path: string, body?: unknown): Promise<T> {
  try {
    return await send<T>(`/api/weekly-checks${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}

export const getQuestions = () => call<StaffQuestions>("/questions");
export const getScores = (cohort: string | null) => call<StaffScores>(cohort ? `/scores/${encodeURIComponent(cohort)}` : "/scores");
export const getTries = (enrollmentId: string, week: number) => call<PersonTries>(`/tries/${encodeURIComponent(enrollmentId)}/${week}`);

/** Each change answers with its week as it now stands. */
type WeekAnswer = { week: StaffWeek };
export const addQuestion = (week: number, draft: QuestionDraft) => call<WeekAnswer>("/question", { week, ...draft });
export const saveQuestion = (q: StaffQuestion, draft: QuestionDraft) => call<WeekAnswer>(`/question/${encodeURIComponent(q.id)}`, { version: q.version, ...draft });
export const turnQuestion = (q: StaffQuestion, to: "remove" | "restore") => call<WeekAnswer>(`/question/${encodeURIComponent(q.id)}/${to}`, { version: q.version });
export const approveWeek = (w: StaffWeek) => call<WeekAnswer>(`/week/${w.week}/approve`, { version: w.version });
export const hideWeek = (w: StaffWeek) => call<WeekAnswer>(`/week/${w.week}/hide`, {});

/** What went wrong, in plain words. */
export function checksErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (isRefusal(e.code)) return REFUSALS[e.code];
    if (e.code === "forbidden") return "This part is for staff with the Weekly checks role, which a super admin gives on Staff access. Without it, an admin can read the questions and approve a week.";
    if (e.code === "bad_question") return "Something in that question can't be saved. Check each part and try again.";
    if (e.code === "salesforce_unavailable") return "Salesforce didn't answer, so this may or may not have saved. Refresh the page to see how it reads.";
  }
  return errorText(e);
}
