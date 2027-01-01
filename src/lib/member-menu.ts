import type { MenuGroup } from "./own-menu";
import type { MemberPlace } from "./member-events";

/**
 * The member menu by area (Seth, Dec 23 2026), in WCF's order. A new line in MEMBER_MENU needs a place here: a test checks.
 * The dog pages come first, as one area everyone coming into the Resiliency Program has (Seth, Dec 31 2026): only the application in it
 * until WCF approves it, then the rest. Someone with a dog has no application line, and the area is "My dog". `also` changes a name when that page is there.
 */
export const MEMBER_AREAS: { id: string; label: string | null; pages: string[]; also?: { page: string; label: string } }[] = [
  { id: "top", label: null, pages: ["home", "board", "fitness", "leaderboard", "labs", "feedback"] },
  { id: "dog", label: "My dog", pages: ["apply", "dog", "practice", "training"], also: { page: "apply", label: "Service dog" } },
  { id: "resiliency", label: "Resiliency", pages: ["class", "workbook", "checks", "checkin"] },
  { id: "community", label: "Community", pages: ["community", "graduates"] },
  { id: "events", label: "Events and volunteering", pages: ["events", "volunteer", "outreach"] },
  { id: "giving", label: "Giving", pages: ["giving", "sponsor", "impact", "shop"], also: { page: "shop", label: "Giving and shop" } },
  { id: "help", label: "Help and account", pages: ["book", "help", "account"] },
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

/** The Resiliency pages: only for someone WCF has in that program (question 14 of the Dec 23 2026 review). */
const RESILIENCY = ["class", "checkin"];

/**
 * Whether a page belongs in this person's menu, by where they are (GET /api/member/place). Seth, Dec 23 2026: Graduates
 * once they finish, the weekly checks while a class runs or one is still open, the workbook from then on, no Resiliency area for someone who isn't
 * in Resiliency. undefined = not known yet: these wait, so the menu never
 * shows a line and then takes it away. null = it can't be known: everything shows, so trouble never hides something they have to do.
 * This only shapes the menu. It never decides who may open a page.
 */
export function fits(page: string, place: MemberPlace | null | undefined): boolean {
  if (place === null) return true;
  if (RESILIENCY.includes(page)) return place?.resiliency === true;
  if (page === "checks") return place?.checks === true;
  if (page === "workbook") return place?.resiliency === true && (place.checks || place.finished);
  if (page === "graduates") return place?.finished === true;
  return true;
}

/** One line of the member menu (MEMBER_MENU in router.ts, which says what each of these is for). */
export interface MemberMenuLine { page: string; href: string; label: string; programOnly?: boolean; handlerOnly?: boolean; applyOnly?: boolean; communityOnly?: boolean; fitnessOnly?: boolean; labsOnly?: boolean; shopOnly?: boolean; bookOnly?: boolean; timesOnly?: boolean; boardOnly?: boolean; outreachOnly?: boolean }
/** Who the menu is for, and what is switched on here (MemberFrame's props say what each one means). */
export interface MenuFor {
  /** The page they are on. */
  at?: string;
  program: boolean; place: MemberPlace | null | undefined; handler: boolean; apply: boolean;
  /** WCF approved their service dog application. */
  approved: boolean;
  /** In no program, and their service dog application is started or WCF asked them for it. */
  applying: boolean;
  community: boolean; fitness: boolean; labs: boolean; shop: boolean; book: boolean; times: boolean; board: boolean; outreach: boolean;
}
/** Whether this line is in their menu. The page someone is on always is, except a program page for someone in no program: the application is all of that they get, and only while they are applying. */
export function offered(x: MemberMenuLine, who: MenuFor): boolean {
  if (x.programOnly && !who.program) return x.applyOnly === true && who.applying && who.apply;
  if (x.page === who.at) return true;
  if (x.programOnly && !fits(x.page, who.place)) return false;
  return (!x.handlerOnly || who.handler || who.approved) && (!x.applyOnly || who.apply) && (!x.communityOnly || who.community) && (!x.fitnessOnly || who.fitness)
    && (!x.labsOnly || who.labs) && (!x.shopOnly || who.shop) && (!x.bookOnly || who.book) && (!x.timesOnly || who.times) && (!x.boardOnly || who.board) && (!x.outreachOnly || who.outreach);
}
