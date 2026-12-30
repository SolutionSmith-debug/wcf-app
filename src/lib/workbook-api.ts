import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import { WORKBOOK_REFUSALS, isWorkbookRefusal, type Branch, type CueWords, type Faq, type PartWords, type PromptWords, type Side, type StaffCue, type StaffCues, type StaffNotes, type StaffPart, type StaffPrompt, type StaffPrompts, type StaffQuestion, type StaffQuestions, type StaffReading, type StaffSaid, type StaffTabs } from "./workbook";

async function call<T>(path: string, body?: unknown): Promise<T> {
  try {
    return await send<T>(`/api/workbook${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
const at = (id: string) => encodeURIComponent(id);
export type QuestionNow = { question: StaffQuestion; faqs: Faq[] };

export const getTabs = () => call<StaffTabs>("/tabs");
export const getQuestions = () => call<StaffQuestions>("/questions");
/** n: that week or module only. */
const lesson = (side: Side | null, n: number | null) => (side && n !== null ? `/${side}/${n}` : "");
export const getSaid = (side: Side | null, n: number | null) => call<StaffSaid>(`/said${lesson(side, n)}`);
export const getNotes = (side: Side | null, n: number | null) => call<StaffNotes>(`/notes${lesson(side, n)}`);
export const getPrompts = () => call<StaffPrompts>("/prompts");
/** answer null = answered in person. */
export const answerQuestion = (q: StaffQuestion, answer: string | null) => call<QuestionNow>(`/questions/${at(q.id)}/answer`, { answer, change: q.answered });
export const putWith = (q: StaffQuestion, faq: string | null) => call<QuestionNow>(`/questions/${at(q.id)}/faq`, { faq });
export const saveFaq = (f: { id: string | null; side: Side | null; question: string; answer: string | null; link: string | null }) => call<{ faqs: Faq[] }>("/faq", f);
export const removeFaq = (id: string) => call<{ faqs: Faq[] }>(`/faq/${at(id)}/remove`, {});
export const savePrompt = (p: StaffPrompt | null, v: PromptWords) => call<StaffPrompt>("/prompts", { id: p?.id ?? null, version: p?.version ?? null, ...v });
export const turnPrompt = (p: StaffPrompt, to: "show" | "hide" | "remove") => call<unknown>(`/prompts/${at(p.id)}/${to}`, { version: p.version });

export const getCues = () => call<StaffCues>("/cues");
export const saveCue = (c: StaffCue | null, v: CueWords) => call<StaffCues>("/cues", { id: c?.id ?? null, version: c?.version ?? null, ...v });
export const turnCues = (branch: Branch, to: "show" | "hide") => call<StaffCues>(`/cues/${to}`, { branch });
export const removeCue = (c: StaffCue) => call<StaffCues>(`/cues/${at(c.id)}/remove`, { version: c.version });

export const getReading = () => call<StaffReading>("/reading");
export const savePart = (p: StaffPart | null, v: PartWords) => call<StaffReading>("/reading", { id: p?.id ?? null, version: p?.version ?? null, ...v });
export const turnParts = (parts: StaffPart[], to: "show" | "hide") => call<StaffReading>(`/reading/${to}`, { parts: parts.map(({ id, version }) => ({ id, version })) });
export const removePart = (p: StaffPart) => call<StaffReading>(`/reading/${at(p.id)}/remove`, { version: p.version });

/** Someone else got there first: the page has to be read again. */
export const movedOn = (e: unknown): boolean => e instanceof ApiError && (e.code === "changed" || e.code === "answered" || e.code === "used" || e.code === "not_found");

/** What went wrong, in plain words. */
export function workbookError(e: unknown): string {
  if (e instanceof ApiError) {
    if (isWorkbookRefusal(e.code)) return WORKBOOK_REFUSALS[e.code];
    if (e.code === "forbidden") return "This is for staff who run the class (Class planning, or the Class facilitator track) or the dog training (Handler training). Super admins and community moderators can read notes too. A super admin gives these roles on Staff access.";
    if (e.code === "not_found") return "That isn't there any more, so it may have been removed. The page now shows how it stands.";
    if (e.code === "rejected" || e.code === "bad_request") return "That can't be saved. Check it isn't empty or too long, then try again.";
    if (e.code === "salesforce_unavailable") return "Salesforce didn't answer, so this may or may not have saved. Refresh the page to see how it stands.";
  }
  return errorText(e);
}
