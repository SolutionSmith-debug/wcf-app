// How someone laid out their menu (Seth, Dec 23 2026: groups that fold, pages pinned to the top, links that move), on the
// staff side and the member side. Every group starts folded, so what is kept is the groups they opened. Kept in this browser
// only, never sent anywhere: the cookies and member privacy notices say so, keep them true. Nothing here decides who may
// open a page. A menu is always built from the pages the person is offered, and this only sorts them.

export interface MenuLink { id: string; href: string; label: string }
/** label null: the links above the groups, which don't fold. */
export interface MenuGroup { id: string; label: string | null; items: MenuLink[] }

export interface OwnMenu {
  /** Groups left open. */
  open: string[];
  /** Pinned pages, in their order. */
  pins: string[];
  /** The order of the links in a group, for the groups someone rearranged. */
  order: Record<string, string[]>;
  /** The order of the groups themselves. */
  groups: string[];
  /** Groups the app has already folded by itself once (a member's Resiliency, when they finish). */
  folded: string[];
}
export const WCF_ORDER: OwnMenu = { open: [], pins: [], order: {}, groups: [], folded: [] };
/** The lists that can be put in order: the pins, the groups, or the links of one group by its id. */
export type MenuList = "pins" | "groups" | (string & {});

const ids = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 40))].slice(0, 80) : []);

/** What was kept, checked: anything that isn't a menu is dropped. */
export function cleanMenu(x: unknown): OwnMenu {
  if (!x || typeof x !== "object") return WCF_ORDER;
  const m = x as Record<string, unknown>;
  const order = m.order && typeof m.order === "object" && !Array.isArray(m.order) ? Object.entries(m.order).slice(0, 20).map(([k, v]) => [k, ids(v)] as const).filter(([, v]) => v.length > 0) : [];
  return { open: ids(m.open), pins: ids(m.pins), order: Object.fromEntries(order), groups: ids(m.groups), folded: ids(m.folded) };
}

/** These ids in the order someone kept. One they never placed (a new page) goes to the end. */
export function arranged(kept: string[] | undefined, all: string[]): string[] {
  const first = (kept ?? []).filter((x) => all.includes(x));
  return [...first, ...all.filter((x) => !first.includes(x))];
}

/** The groups in the order someone kept. A new group goes right after the one it follows in WCF's order, so a group that was split in two stays together. */
export function groupOrder(kept: string[], all: string[]): string[] {
  const out = kept.filter((x) => all.includes(x));
  all.forEach((x, i) => { if (!out.includes(x)) out.splice((i > 0 ? out.indexOf(all[i - 1]!) + 1 : 0) || out.length, 0, x); });
  return out;
}

/**
 * The whole list after the part on screen was put in a new order. A page that isn't offered right now (still loading, or
 * switched off) keeps its place, so it doesn't jump to the end when it comes back.
 */
export function reordered(kept: string[] | undefined, all: string[], shown: string[]): string[] {
  let next = 0;
  return arranged(kept, all).map((x) => (shown.includes(x) ? shown[next++] : x));
}

/** The menu as this person has it: their pins, then the groups and links in their order. A pinned page stays in its group too. */
export function laidOut(menu: MenuGroup[], own: OwnMenu): { pins: MenuLink[]; groups: MenuGroup[] } {
  const every = menu.flatMap((g) => g.items);
  const named = menu.filter((g) => g.label !== null);
  const sorted = groupOrder(own.groups, named.map((g) => g.id)).map((id) => named.find((g) => g.id === id)!);
  return {
    pins: own.pins.flatMap((id) => every.find((x) => x.id === id) ?? []),
    groups: [...menu.filter((g) => g.label === null), ...sorted]
      .map((g) => ({ ...g, items: arranged(own.order[g.id], g.items.map((x) => x.id)).map((id) => g.items.find((x) => x.id === id)!) })),
  };
}

/** A list put in a new order. `every` is the whole menu, with the pages this person isn't offered right now. */
export function withOrder(own: OwnMenu, every: MenuGroup[], list: MenuList, shown: string[]): OwnMenu {
  if (list === "pins") return { ...own, pins: reordered(own.pins, own.pins, shown) };
  if (list === "groups") { const all = every.filter((g) => g.label !== null).map((g) => g.id); return { ...own, groups: reordered(groupOrder(own.groups, all), all, shown) }; }
  return { ...own, order: { ...own.order, [list]: reordered(own.order[list], every.find((g) => g.id === list)?.items.map((x) => x.id) ?? shown, shown) } };
}

const without = (list: string[], id: string) => list.filter((x) => x !== id);
export const flipped = (list: string[], id: string): string[] => (list.includes(id) ? without(list, id) : [...list, id]);

/**
 * Folds a group for someone once, when `finished` first turns true. They can open it again and it stays open.
 * If it turns false again (a new class, or another person on a shared browser), the next finish folds it once more.
 */
export function foldOnce(own: OwnMenu, group: string, finished: boolean): OwnMenu {
  if (own.folded.includes(group) === finished) return own;
  return finished ? { ...own, open: without(own.open, group), folded: [...own.folded, group] } : { ...own, folded: without(own.folded, group) };
}
