import type { MenuGroup } from "./own-menu";

/**
 * The member menu by area (Seth, Dec 23 2026), in WCF's order. A new line in MEMBER_MENU needs a place here: a test checks.
 * My dog comes first: only dog handlers have it, and it is their daily work. `also` changes a name when that page is there.
 */
export const MEMBER_AREAS: { id: string; label: string | null; pages: string[]; also?: { page: string; label: string } }[] = [
  { id: "top", label: null, pages: ["home", "fitness"] },
  { id: "dog", label: "My dog", pages: ["dog", "practice", "training", "dogLessons"] },
  { id: "resiliency", label: "Resiliency", pages: ["class", "course", "checks", "checkin"] },
  { id: "community", label: "Community", pages: ["community", "graduates"] },
  { id: "events", label: "Events and volunteering", pages: ["events", "volunteer"] },
  { id: "giving", label: "Giving", pages: ["giving", "sponsor", "impact", "shop"], also: { page: "shop", label: "Giving and shop" } },
  { id: "help", label: "Help and account", pages: ["help", "account"] },
];

/** These pages in their areas, with no area left empty. A page with no area goes at the top, so it is never lost. */
export function memberGroups(pages: { page: string; href: string; label: string }[]): MenuGroup[] {
  const placed = new Set(MEMBER_AREAS.flatMap((a) => a.pages));
  return MEMBER_AREAS.map((a) => {
    const want = a.label === null ? [...a.pages, ...pages.filter((x) => !placed.has(x.page)).map((x) => x.page)] : a.pages;
    return {
      id: a.id, label: a.also && pages.some((x) => x.page === a.also?.page) ? a.also.label : a.label,
      items: want.flatMap((p) => pages.filter((x) => x.page === p)).map((x) => ({ id: x.page, href: x.href, label: x.label })),
    };
  }).filter((g) => g.items.length > 0);
}
