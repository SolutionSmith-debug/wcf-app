// The staff calls for setting up a class (worker/class-setup.ts), and what to say when one doesn't work.
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import { setupWords, type ClassAbout, type ClassSetup, type ClassTimes, type ClassWaiting } from "./class-setup";

async function call<T = ClassSetup>(path: string, body?: unknown): Promise<T> {
  try {
    return await send<T>(`/api/class-setup${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
/** The class a change is for, as this page showed it. */
interface Shown { id: string; stamp: string }
const as = (c: Shown) => ({ cohort: c.id, stamp: c.stamp });

export const setupApi = {
  board: (id: string | null) => call(id ? `?id=${encodeURIComponent(id)}` : ""),
  create: (v: ClassAbout & ClassTimes) => call("/create", v),
  details: (c: Shown, v: ClassAbout) => call("/details", { ...as(c), ...v }),
  /** tell: they know this emails everyone in the class. */
  schedule: (c: Shown, v: ClassTimes, tell: boolean) => call("/schedule", { ...as(c), ...v, tell }),
  quiet: (c: Shown) => call("/quiet", { cohort: c.id }),
  seats: (c: Shown, offer: boolean) => call("/seats", { ...as(c), offer }),
  waiting: (id: string) => call<ClassWaiting>(`/waiting?id=${encodeURIComponent(id)}`),
  /** One person. They get the class’s welcome email, so this is only for the button that says so. */
  place: async (c: Shown, person: string) => {
    const once = () => call<{ placed: string }>("/place", { ...as(c), person });
    // No answer doesn't mean it wasn't saved. Asking again is safe: whoever is in already stays in, and nothing is sent twice.
    try { return await once(); } catch (e) { if (lostAnswer(e)) return await once(); throw e; }
  },
  emails: (c: Shown, on: boolean) => call("/emails", { ...as(c), on }),
  start: (c: Shown) => call("/start", as(c)),
  remove: (c: Shown) => call("/remove", as(c)),
};

/** Salesforce, or the connection, never said how it went. */
export const lostAnswer = (e: unknown): boolean => !(e instanceof ApiError) || e.code === "salesforce_unavailable";
export const setupErrorText = (e: unknown): string => (e instanceof ApiError && setupWords(e.code)) || errorText(e);
