// The page's calls for Answers to copy (worker/grant-answers.ts).
import { ApiError, errorText, staffSend } from "./api";
import type { GrantAnswer, GrantAnswerList, GrantAnswerSave } from "./grant-answers";
import { saveOnce } from "./save-once";

const BASE = "/api/grant-answers";
const post = <T,>(path: string, body: unknown, key?: string) => staffSend<T>(path, { method: "POST", body: JSON.stringify(body), ...(key ? { headers: { "X-WCF-Save": key } } : {}) });

export const grantApi = {
  list: () => staffSend<GrantAnswerList>(BASE),
  earlier: (key: string) => staffSend<{ answers: GrantAnswer[] }>(`${BASE}/earlier/${encodeURIComponent(key)}`),
  save: (s: GrantAnswerSave) => saveOnce(`grant-answer:${s.key ?? "new"}`, s, (key) => post<{ answer: GrantAnswer }>(BASE, s, key)),
  takeOff: (key: string, seen: string) => post<{ key: string }>(`${BASE}/off`, { key, seen }),
};

export function grantErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "forbidden": return "Grant answers are for people with the Development role. A super admin can give you that role on Staff access.";
    case "salesforce_unavailable": return e instanceof ApiError && e.unsure ? "Salesforce didn't answer, so this may or may not be saved. Refresh the page and look before you save again." : errorText(e);
    case "answer_changed": return "Someone changed this answer after you opened it. Refresh the page, look at what's there now, then make your change again.";
    case "source_needed": return "Say where the answer comes from and the day it was true, so the next person can trust it.";
    case "bad_date": return "Check the dates. The day it was true can't be in the future.";
    case "bad_figures": return "Check the figures. Whole dollars only, with at least one line filled in.";
    case "no_private": return "That looks like a sign-in, a Social Security number or a bank account. Take it out: those never go here.";
    default: return errorText(e);
  }
}
