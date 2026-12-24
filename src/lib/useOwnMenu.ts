import { useCallback, useSyncExternalStore } from "react";
import { WCF_ORDER, cleanMenu, flipped, withOrder, type MenuGroup, type MenuList, type OwnMenu } from "./own-menu";

// Where someone's own menu is kept: this browser, and nowhere else (see own-menu.ts). One for each side of the app.

const isPlain = (m: OwnMenu) => !m.open.length && !m.pins.length && !m.groups.length && !m.folded.length && !Object.keys(m.order).length;

export interface MenuStore { use: () => OwnMenu; change: (f: (m: OwnMenu) => OwnMenu) => void }

function menuStore(key: string): MenuStore {
  let now: OwnMenu | null = null;
  const listeners = new Set<() => void>();
  const stored = (): OwnMenu => {
    try {
      return cleanMenu(JSON.parse(localStorage.getItem(key) ?? "null"));
    } catch {
      return WCF_ORDER;
    }
  };
  const read = () => (now ??= stored());
  const subscribe = (f: () => void) => {
    listeners.add(f);
    // Another tab changed it.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== key) return;
      now = stored();
      f();
    };
    window.addEventListener("storage", onStorage);
    return () => { listeners.delete(f); window.removeEventListener("storage", onStorage); };
  };
  const change = (f: (m: OwnMenu) => OwnMenu) => {
    const next = f(read());
    if (next === now) return;
    now = next;
    try {
      if (isPlain(next)) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* storage is blocked: it lasts until the page closes */
    }
    listeners.forEach((l) => l());
  };
  return { use: () => useSyncExternalStore(subscribe, read, () => WCF_ORDER), change };
}

export const staffMenu = menuStore("wcf-staff-menu");
export const memberMenu = menuStore("wcf-member-menu");

/** What someone can do to their menu. */
export function useOwnMenu(store: MenuStore, every: MenuGroup[]) {
  const own = store.use();
  return {
    own,
    fold: useCallback((group: string) => store.change((m) => ({ ...m, open: flipped(m.open, group) })), [store]),
    pin: useCallback((page: string) => store.change((m) => ({ ...m, pins: flipped(m.pins, page) })), [store]),
    put: useCallback((list: MenuList, shown: string[]) => store.change((m) => withOrder(m, every, list, shown)), [store, every]),
    /** WCF's order again, with nothing pinned. Which groups are open doesn't change. */
    reset: useCallback(() => store.change((m) => ({ ...m, pins: [], order: {}, groups: [] })), [store]),
    /** Takes a reset back. */
    restore: useCallback((was: OwnMenu) => store.change((m) => ({ ...m, pins: was.pins, order: was.order, groups: was.groups })), [store]),
  };
}
