import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import { FITNESS_REFUSALS, isFitnessRefusal, type FitnessWords, type SharedLogs, type StaffFitness, type StaffFitnessItem } from "./fitness";

async function call<T>(path: string, body?: unknown): Promise<T> {
  try {
    return await send<T>(`/api/fitness${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
export const getItems = () => call<StaffFitness>("/items");
export const saveItem = (i: StaffFitnessItem | null, v: FitnessWords) => call<StaffFitnessItem>("/items", { id: i?.id ?? null, version: i?.version ?? null, ...v });
export const turnItem = (i: StaffFitnessItem, to: "show" | "hide" | "remove") => call<unknown>(`/items/${encodeURIComponent(i.id)}/${to}`, { version: i.version });
export const getShared = () => call<SharedLogs>("/shared");

/** What went wrong, in plain words. */
export function fitnessError(e: unknown): string {
  if (e instanceof ApiError) {
    if (isFitnessRefusal(e.code)) return FITNESS_REFUSALS[e.code];
    if (e.code === "forbidden") return "Only admins can change what members see here.";
    if (e.code === "rejected" || e.code === "bad_request") return "Something here can't be saved. Check each part and try again.";
    if (e.code === "salesforce_unavailable") return "Salesforce didn't answer, so this may or may not have saved. Refresh the page to see how it stands.";
  }
  return errorText(e);
}
export const sharedError = (e: unknown): string =>
  e instanceof ApiError && e.code === "forbidden" ? "This is only for staff with the Shared workout logs role. A super admin can give it on Staff access." : fitnessError(e);
