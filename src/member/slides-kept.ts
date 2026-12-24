import { cleanSeen } from "../lib/slides-seen";

// How many of a module's slides were seen, kept in this browser only and never sent anywhere: the cookies and member
// privacy notices say so, keep them true.
const KEY = "wcf-slides-seen";

function all(): Record<string, number> {
  try {
    return cleanSeen(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return {};
  }
}

export const slidesSeen = (n: number): number => all()[n] ?? 0;

/** 0 forgets the module: once its quiz has been sent, Salesforce knows the slides are done. */
export function keepSlidesSeen(n: number, seen: number): void {
  const now = all();
  if ((now[n] ?? 0) === seen) return;
  if (seen > 0) now[n] = seen;
  else delete now[n];
  try {
    if (Object.keys(now).length) localStorage.setItem(KEY, JSON.stringify(now));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage is blocked: it lasts until they leave the module */
  }
}
