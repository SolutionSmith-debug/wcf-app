import { ApiError } from "../lib/api";

// One rule for every save (Seth, Dec 28 2026): a save pressed after the sign-in ended never leaves the page, so nobody loses
// what they typed. It says to copy it and sign in again (memberError). Only opening a page goes to the sign-in page.

/** Fired when a save was refused because the sign-in is over: the page then stays up for a while (useStaySignedIn.ts). */
export const KEPT_EVENT = "wcf:kept";
const OVER = ["idle", "expired", "unauthenticated", "someone_else"];
export const isSignedOut = (e: unknown): boolean => e instanceof ApiError && OVER.includes(e.code);

/** Runs a save. A 401 comes out as a plain refusal, because pages take a 401 to mean "go to the sign-in page". */
export async function keepPage<T>(save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401) throw e;
    window.dispatchEvent(new Event(KEPT_EVENT));
    throw new ApiError(403, e.code, e.body);
  }
}
