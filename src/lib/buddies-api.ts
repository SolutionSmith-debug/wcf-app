// The staff calls for battle buddies (worker/buddies.ts), and what to say when one doesn't work.
import { ApiError, SIGNED_OUT_EVENT, send } from "./api";
import type { StaffBuddies } from "./buddies";
import { runErrorText } from "./run-class-api";

async function call(path: string, body?: unknown): Promise<StaffBuddies> {
  try {
    return await send<StaffBuddies>(`/api/buddies${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {});
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
export const buddiesApi = {
  list: (cohort: string) => call(`?cohort=${encodeURIComponent(cohort)}`),
  pair: (cohort: string, groups: string[][]) => call("/pair", { cohort, groups }),
  split: (cohort: string, group: string) => call("/split", { cohort, group }),
};

export function buddiesErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "changed": return "Someone in that group already has a buddy, or left the class, since this page opened. Nothing was saved. The list is up to date now.";
    case "own_record": return "You're in this class yourself, so someone else has to choose your buddy.";
    case "class_over": return "This class is finished, so its buddies can't be changed.";
    default: return runErrorText(e);
  }
}
