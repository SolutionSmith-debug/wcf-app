// The staff page's calls for Feedback (worker/feedback.ts).
import { ApiError, errorText, staffSend } from "./api";
import type { FeedbackItem, FeedbackList, FeedbackSend, FeedbackShow, FeedbackState, StaffFeedback } from "./feedback";
import { saveOnce } from "./save-once";

const BASE = "/api/feedback";

export const feedbackApi = {
  mine: () => staffSend<StaffFeedback>(BASE),
  send: (f: FeedbackSend) => saveOnce("feedback", f, (key) => staffSend<StaffFeedback>(BASE, { method: "POST", body: JSON.stringify(f), headers: { "X-WCF-Save": key } })),
  all: (show: FeedbackShow) => staffSend<FeedbackList>(`${BASE}/all/${show}`),
  /** was: how it stood on the page, so nobody changes it over someone else's change. */
  move: (id: string, was: FeedbackState, state: FeedbackState) => staffSend<FeedbackItem>(`${BASE}/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ was, state }) }),
};

export function feedbackError(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "forbidden": return "Only admins read what people send. You can still send your own.";
    case "enough": return "That’s the most this sign-in can send in one day. Try again tomorrow, or ask an admin on Team chat.";
    case "changed": return "Someone else changed this one just now. Refresh the page to see where it stands.";
    case "not_found": return "This one isn’t in Salesforce any more.";
    default: return errorText(e);
  }
}
