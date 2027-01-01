// The page's calls for the facts grant forms ask for (worker/grant-answers.ts).
import { ApiError, errorText, staffSend } from "./api";
import type { GrantAnswer, GrantAnswerList, GrantAnswerSave } from "./grant-answers";
import type { GrantFacts, PublicReturns } from "./grant-live";
import type { ProgramResultsPage } from "./grant-results";
import { saveOnce } from "./save-once";

const BASE = "/api/grant-answers";
const post = <T,>(path: string, body: unknown, key?: string) => staffSend<T>(path, { method: "POST", body: JSON.stringify(body), ...(key ? { headers: { "X-WCF-Save": key } } : {}) });

export const RESULTS_PDF = `${BASE}/results/pdf`;

export const grantApi = {
  list: () => staffSend<GrantAnswerList>(BASE),
  /** Counted from WCF's own records right now. */
  facts: () => staffSend<GrantFacts>(`${BASE}/now`),
  /** What changed for people in the Resiliency Program. */
  results: () => staffSend<ProgramResultsPage>(`${BASE}/results`),
  /** WCF's tax returns as the public can read them. */
  returns: () => staffSend<PublicReturns>(`${BASE}/returns`),
  earlier: (key: string) => staffSend<{ answers: GrantAnswer[] }>(`${BASE}/earlier/${encodeURIComponent(key)}`),
  /** Someone looked at an answer and it is still right: the same words, saved again with the day and who. */
  confirm: ({ key, part, question, answer, short, source, asOf, note, id }: GrantAnswer) => grantApi.save({ key, part, question, answer, short, source, asOf, note, check: false, confirmed: true, seen: id }),
  save: (s: GrantAnswerSave): Promise<{ answer: GrantAnswer }> => saveOnce(`grant-answer:${s.key ?? "new"}`, s, (key) => post<{ answer: GrantAnswer }>(BASE, s, key)),
  takeOff: (key: string, seen: string) => post<{ key: string }>(`${BASE}/off`, { key, seen }),
};

export function grantErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "returns_unavailable": return "The public tax returns couldn't be read just now.";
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
