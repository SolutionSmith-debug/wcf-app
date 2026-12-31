// The staff calls for giving histories and thank-yous (worker/giving.ts).
import { ApiError, staffSend } from "./api";
import { devErrorText } from "./development-api";
import { CANT_EMAIL, CANT_EMAIL_TEXT } from "./giving";
import type { DonorData, DonorsData, FoundDonors, GiftAnswer, GiftNamed, Note, RuleInput, RulesData, SavedData, SavedThanks, SkipReason, ThanksData, ThanksWhen } from "./giving";
import { saveOnce } from "./save-once";

const call = <T>(path: string, body?: unknown, key?: string): Promise<T> =>
  staffSend<T>(`/api/giving/${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body), ...(key ? { headers: { "X-WCF-Save": key } } : {}) });

export const givingApi = {
  donors: (year: number) => call<DonorsData>(`donors?year=${year}`),
  find: (q: string) => call<FoundDonors>("find", { q }),
  donor: (id: string) => call<DonorData>(`donor/${encodeURIComponent(id)}`),
  answer: (id: string, what: GiftAnswer | "", value?: number) => call<{ ok: true }>("answer", { id, what, ...(value === undefined ? {} : { value }) }),
  thanks: () => call<ThanksData>("thanks"),
  done: (id: string, tracking: string) => call<ThanksData>("thanks", { id, step: "done", ...(tracking.trim() ? { tracking } : {}) }),
  skip: (id: string, reason: SkipReason) => call<ThanksData>("thanks", { id, step: "skip", reason }),
  undo: (id: string) => call<ThanksData>("thanks", { id, step: "undo" }),
  add: (donor: string, kind: "Gift to mail" | "Personal thank-you", item: string) => {
    const body = { donor, kind, ...(kind === "Gift to mail" ? { item } : {}) };
    return saveOnce(`thank-you:${donor}`, body, (key) => call<{ ok: true }>("add", body, key));
  },
  rules: () => call<RulesData>("rules"),
  saveRule: (r: RuleInput) => saveOnce("thank-you-rule", r, (key) => call<RulesData>("rules", r, key)),
  /** A rule's email, with a made-up gift where the rule names one. */
  sample: (when: ThanksWhen, subject: string, message: string) => call<{ ok: true }>("sample", { when, subject, message }),
  /** An email someone writes by hand, with the gift it names. */
  sampleNote: (donor: string, about: GiftNamed | null, subject: string, message: string) => call<{ ok: true }>("sample", { ...(about ? { donor, ...about } : {}), subject, message }),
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
    case "gift_changed": return "That gift changed in Salesforce since you opened this, so nothing was sent. Your words are still here. Pick the gift again.";
    case "not_sent": return "Salesforce couldn't send that email, so it didn't go. Try again in a minute.";
    default: return devErrorText(e);
  }
}
