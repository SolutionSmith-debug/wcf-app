// The staff calls for giving histories and thank-yous (worker/giving.ts).
import { ApiError, SIGNED_OUT_EVENT, send } from "./api";
import { devErrorText } from "./development-api";
import { CANT_EMAIL, CANT_EMAIL_TEXT } from "./giving";
import type { DonorData, DonorsData, GiftAnswer, Note, RuleInput, RulesData, SavedData, SavedThanks, SkipReason, ThanksData, ThanksWhen } from "./giving";
import { saveOnce } from "./save-once";

async function call<T>(path: string, body?: unknown, key?: string): Promise<T> {
  try {
    return await send<T>(`/api/giving/${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body), ...(key ? { headers: { "X-WCF-Save": key } } : {}) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}

export const givingApi = {
  donors: (year: number) => call<DonorsData>(`donors?year=${year}`),
  donor: (id: string) => call<DonorData>(`donor/${encodeURIComponent(id)}`),
  answer: (id: string, what: GiftAnswer | "", value?: number) => call<{ ok: true }>("answer", { id, what, ...(value === undefined ? {} : { value }) }),
  thanks: () => call<ThanksData>("thanks"),
  done: (id: string, tracking: string) => call<ThanksData>("thanks", { id, step: "done", ...(tracking.trim() ? { tracking } : {}) }),
  skip: (id: string, reason: SkipReason) => call<ThanksData>("thanks", { id, step: "skip", reason }),
  undo: (id: string) => call<ThanksData>("thanks", { id, step: "undo" }),
  add: (donor: string, kind: "Gift to mail" | "Personal thank-you", item: string) => call<{ ok: true }>("add", { donor, kind, ...(kind === "Gift to mail" ? { item } : {}) }),
  rules: () => call<RulesData>("rules"),
  saveRule: (r: RuleInput) => call<RulesData>("rules", r),
  /** when: the rule it is for, or null for an email someone writes by hand. */
  sample: (when: ThanksWhen | null, subject: string, message: string) => call<{ ok: true }>("sample", { ...(when ? { when } : {}), subject, message }),
  saved: () => call<SavedData>("saved"),
  saveWords: (s: Omit<SavedThanks, "id"> & { id?: string }) => saveOnce("thanks-words", s, (key) => call<SavedData>("saved", s, key)),
  removeWords: (id: string, removed: boolean) => call<SavedData>("saved", { id, removed }),
  /** Goes to the donor now. The same press never sends twice. */
  note: (n: Note) => saveOnce("thanks-note", n, (key) => call<ThanksData>("note", n, key)),
};
/** The same PDF the donor can make (a plain download, signed in by cookie). */
export const donorPdf = (id: string, year: number): string => `/api/giving/donor/${encodeURIComponent(id)}/${year}.pdf`;

export function givingErrorText(e: unknown): string {
  const code = e instanceof ApiError ? e.code : "", cant = CANT_EMAIL.find((x) => x === code);
  if (cant) return CANT_EMAIL_TEXT[cant];
  switch (code) {
    case "bad_value": return "Type what the donor got in return was worth, more than $0.";
    case "value_too_big": return "What they got in return can't be worth more than they paid.";
    case "bad_state": return "Someone else just changed that one. Refresh the page to see where it stands.";
    case "super_admin_only": return "Only a super admin can change the thank-you rules.";
    case "name_missing": return "Give it a name.";
    case "item_missing": return "Say what the thank-you gift is.";
    case "subject_missing": return "Write a subject for the email.";
    case "message_missing": return "Write the message the donor will read.";
    case "minimum_missing": return "A year total needs an amount above $0.";
    case "bad_amount": return "Amounts go from $0 to $1,000,000.";
    case "too_long": return "That text is too long. Shorten it and try again.";
    case "not_sent": return "Salesforce couldn't send that email, so it didn't go. Try again in a minute.";
    default: return devErrorText(e);
  }
}
