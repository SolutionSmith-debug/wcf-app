import { pageMark } from "../lib/page-mark";

// Words typed in a workbook box and not saved yet. Kept in this tab only (sessionStorage), under the mark of the member who typed
// them, because a phone can drop the tab while Zoom is in front, and a long class can end a quiet sign-in. They go once they are
// saved, when the member signs out, when someone else signs in here, and when the tab closes. Never sent anywhere. The cookies and
// member privacy notices say so: keep them true.
const KEY = "wcf-workbook-unsaved";
/** Said this way so the tests, which run without a browser, can stand one in. */
type Store = { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void; removeItem: (k: string) => void };
const tab = (): Store => (globalThis as unknown as { sessionStorage: Store }).sessionStorage;
interface Kept { who: string; words: Record<string, string> }
export type Drafts = Pick<Map<string, string>, "get" | "has" | "set" | "delete">;

let now: Kept | null = null;
const nobody = (): Kept => ({ who: pageMark() ?? "", words: {} });

function read(): Kept | null {
  try {
    const k = JSON.parse(tab().getItem(KEY) ?? "null") as Partial<Kept> | null;
    if (typeof k?.who !== "string" || typeof k.words !== "object" || k.words === null) return null;
    return { who: k.who, words: Object.fromEntries(Object.entries(k.words).filter(([, v]) => typeof v === "string")) };
  } catch {
    return null;
  }
}
function write(): void {
  try {
    if (now && now.who && Object.keys(now.words).length) tab().setItem(KEY, JSON.stringify(now));
    else tab().removeItem(KEY);
  } catch {
    /* storage is blocked or full: the words last until the page closes */
  }
}
/** This member's. Anyone else's are dropped before a box can show them. */
function mine(): Kept {
  now ??= read();
  if (now?.who !== (pageMark() ?? "")) { now = nobody(); write(); }
  return now;
}

/** One lesson's boxes, by name. */
export function draftsOf(lesson: string): Drafts {
  const at = (box: string) => `${lesson}/${box}`;
  return {
    get: (box) => mine().words[at(box)],
    has: (box) => Object.hasOwn(mine().words, at(box)),
    set(box, text) { mine().words[at(box)] = text; write(); return this as Map<string, string>; },
    delete(box) { const had = this.has(box); delete mine().words[at(box)]; write(); return had; },
  };
}
/** Someone signed in: whatever another member left in this tab goes. */
export const keepOwnDrafts = (): void => { mine(); };
export const forgetDrafts = (): void => { now = null; try { tab().removeItem(KEY); } catch { /* storage is blocked */ } };
