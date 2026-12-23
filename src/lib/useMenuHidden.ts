import { useCallback, useSyncExternalStore } from "react";

// Whether the menu beside the page is folded away (Seth, Dec 23 2026), on the staff side and the member side. The menu
// shows until someone hides it. Kept in this browser only, never sent anywhere: the cookies and member privacy notices
// say so, keep them true. Showing the menu again clears it. Phones have their own menus and don't use this.
const KEY = "wcf-menu-hidden";
let hidden: boolean | null = null;
const listeners = new Set<() => void>();

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
const read = (): boolean => (hidden ??= stored());

function set(v: boolean): void {
  hidden = v;
  try {
    if (v) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* storage is blocked: it lasts until the page closes */
  }
  listeners.forEach((f) => f());
}

function subscribe(f: () => void) {
  listeners.add(f);
  // Another tab hid or showed it.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== KEY) return;
    hidden = stored();
    f();
  };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(f); window.removeEventListener("storage", onStorage); };
}

/** Is the side menu hidden, and a function that hides or shows it. */
export function useMenuHidden(): { hidden: boolean; toggle: () => void } {
  const now = useSyncExternalStore(subscribe, read, () => false);
  return { hidden: now, toggle: useCallback(() => set(!read()), []) };
}
