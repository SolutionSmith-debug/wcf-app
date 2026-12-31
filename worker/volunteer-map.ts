// Where volunteers are, for the skills map: turns the rough place Salesforce sends for each volunteer (a 5-digit ZIP code
// and state, or a phone's area code) into one of the wide areas in src/lib/volunteer-areas.ts, and counts skills by area.
//
// The ZIP code and the area code stop here. The browser gets the area and whether it came from an address or a phone
// number, because people keep a number when they move: an area from a phone number is a good guess, not a fact.
//
// It also gets the county (Seth, Dec 31 2026), from a ZIP code only: an area code covers several, so it never names one.

import { STATES } from "../src/lib/development";
import type { VolunteerArea } from "../src/lib/events-types";
import { ABROAD, FLORIDA_AREAS, FL_UNKNOWN, NOWHERE, NO_COUNTY, countyId, countyTitle, fipsOf } from "../src/lib/volunteer-areas";
import { countyName } from "./county-names";
import { countyOf } from "./zip-county";

/** county: "county-12099", "no-county" or "abroad". oddZip: there is a ZIP code, but it says no county. */
export interface Placed { area: string; by: "address" | "phone" | null; county: string; oddZip: boolean }

/** U.S. area codes (Wikipedia, "List of North American Numbering Plan area codes", December 2026). One not here places nobody. */
const CODES: Record<string, string> = {
  "FL-panhandle": "850 448", "FL-jacksonville": "904 324", "FL-daytona": "386", "FL-gainesville": "352", "FL-orlando": "407 689", "FL-space-coast": "321",
  "FL-tampa-bay": "813 656 727", "FL-heartland": "863", "FL-treasure-coast": "772", "FL-sarasota": "941", "FL-southwest": "239", "FL-palm-beach": "561 728",
  "FL-broward": "954 754", "FL-miami": "305 786 645",
  AL: "205 251 256 334 483 659 938", AK: "907", AZ: "480 520 602 623 928", AR: "327 479 501 870",
  CA: "209 213 279 310 323 341 350 357 369 408 415 424 442 510 530 559 562 619 626 628 650 657 661 669 707 714 738 747 760 805 818 820 831 837 840 858 909 916 925 949 951",
  CO: "303 719 720 748 970 983", CT: "203 475 860 959", DE: "302", DC: "202 771", GA: "229 404 470 478 678 706 762 770 912 943", HI: "808", ID: "208 986",
  IL: "217 224 309 312 331 447 464 618 630 708 730 773 779 815 847 861 872", IN: "219 260 317 463 574 765 812 930", IA: "319 515 563 641 712", KS: "316 620 785 913",
  KY: "270 364 502 606 859", LA: "225 318 337 457 504 985", ME: "207", MD: "227 240 301 410 443 667", MA: "339 351 413 508 617 774 781 857 978",
  MI: "231 248 269 313 517 586 616 679 734 810 906 947 989", MN: "218 320 507 612 651 763 924 952", MS: "228 471 601 662 769", MO: "235 314 417 557 573 636 660 816 975",
  MT: "406", NE: "308 402 531", NV: "702 725 775", NH: "603", NJ: "201 551 609 640 732 848 856 862 908 973", NM: "505 575",
  NY: "212 315 329 332 347 363 516 518 585 607 624 631 646 680 716 718 838 845 914 917 929 934", NC: "252 336 472 704 743 828 910 919 980 984", ND: "701",
  OH: "216 220 234 283 326 330 380 419 436 440 513 567 614 740 937", OK: "405 539 572 580 918", OR: "458 503 541 971",
  PA: "215 223 267 272 412 445 484 570 582 610 717 724 814 835 878", RI: "401", SC: "803 821 839 843 854 864", SD: "605", TN: "423 615 629 729 731 865 901 931",
  TX: "210 214 254 281 325 346 361 409 430 432 469 512 621 682 713 726 737 806 817 830 832 903 915 936 940 945 956 972 979", UT: "385 435 801", VT: "802",
  VA: "276 434 540 571 686 703 757 804 826 948", WA: "206 253 360 425 509 564", WV: "304 681", WI: "262 274 353 414 534 608 715 920", WY: "307",
  AS: "684", GU: "671", MP: "670", PR: "787 939", VI: "340",
};
const AREA_OF_CODE = new Map(Object.entries(CODES).flatMap(([area, codes]) => codes.split(" ").map((c) => [c, area] as const)));
const AREA_OF_COUNTY = new Map(FLORIDA_AREAS.flatMap((a) => a.fips.map((f) => [f, a.id] as const)));
const STATE_OF_FIPS = new Map(Object.entries(STATES).filter(([, s]) => s.fips).map(([code, s]) => [s.fips, code]));
const STATE_OF_NAME = new Map(Object.entries(STATES).flatMap(([code, s]) => [[code, code], [s.name.toUpperCase(), code]] as const));

/** Salesforce's {zip, state, ac} or {abroad} for one volunteer, checked and turned into an area. Null when it sent none. */
export function placedIn(place: unknown): Placed | null {
  if (!place || typeof place !== "object") return null;
  const p = place as Record<string, unknown>;
  if (p.abroad === true) return { area: ABROAD, by: "address", county: ABROAD, oddZip: false };
  const county = typeof p.zip === "string" ? countyOf(p.zip) : null;
  return { ...areaFrom(p, county), county: county ? countyId(county) : NO_COUNTY, oddZip: !county && typeof p.zip === "string" };
}

function areaFrom(p: Record<string, unknown>, county: string | null): Pick<Placed, "area" | "by"> {
  const state = county ? STATE_OF_FIPS.get(county.slice(0, 2)) : typeof p.state === "string" ? STATE_OF_NAME.get(p.state.trim().toUpperCase()) : undefined;
  const phone = typeof p.ac === "string" ? AREA_OF_CODE.get(p.ac) : undefined;
  const part = county ? AREA_OF_COUNTY.get(county) : undefined;
  if (part) return { area: part, by: "address" };
  // In Florida by address, but the ZIP code is missing or only holds PO boxes: a Florida phone number says which part.
  if (state === "FL") return phone?.startsWith("FL-") ? { area: phone, by: "phone" } : { area: FL_UNKNOWN, by: "address" };
  if (state) return { area: state, by: "address" };
  return phone ? { area: phone, by: "phone" } : { area: NOWHERE, by: null };
}

/** Volunteers by area, most first: how many, how many of those by address, and how many have each skill and skill group. */
export function countAreas(rows: { place: Pick<Placed, "area" | "by"> | null; skills: string[]; groups: string[] }[]): VolunteerArea[] {
  const at = new Map<string, { people: number; byAddress: number; groups: Map<string, number>; skills: Map<string, number> }>();
  const add = (m: Map<string, number>, names: string[]) => { for (const n of new Set(names)) m.set(n, (m.get(n) ?? 0) + 1); };
  for (const r of rows) {
    const id = r.place?.area ?? NOWHERE;
    let a = at.get(id);
    if (!a) at.set(id, (a = { people: 0, byAddress: 0, groups: new Map(), skills: new Map() }));
    a.people++;
    if (r.place?.by === "address") a.byAddress++;
    add(a.groups, r.groups);
    add(a.skills, r.skills);
  }
  return [...at].map(([id, a]) => ({ id, people: a.people, byAddress: a.byAddress, groups: Object.fromEntries(a.groups), skills: Object.fromEntries(a.skills) }))
    .sort((a, b) => b.people - a.people || a.id.localeCompare(b.id));
}

/** What these counties are called, by id. */
export function namesOf(ids: Iterable<string>): Record<string, string> {
  return Object.fromEntries([...new Set(ids)].flatMap((id) => {
    const fips = fipsOf(id), name = fips && countyName(fips);
    return name ? [[id, countyTitle(fips, name)]] : [];
  }));
}
