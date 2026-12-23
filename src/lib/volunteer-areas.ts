// The areas on the volunteer skills map (Volunteers page, "Skills map"): shared by the Worker (worker/volunteer-map.ts),
// the page and scripts/build-geo.mjs, so all three agree on them. No browser or Worker globals here.
//
// Florida, where most volunteers are, is split into 14 groups of counties that follow its telephone area codes; everywhere
// else is a whole state. Areas are this wide on purpose. Most volunteers can only be placed by a phone's area code, and an
// area never comes close to saying where someone lives.
import { STATES } from "./development";

export interface FloridaArea { id: string; name: string; short: string; /** What the area takes in, where its name doesn't say. */ counties: string | null; fips: string[] }

export const FLORIDA_AREAS: readonly FloridaArea[] = [
  { id: "FL-panhandle", name: "Panhandle", short: "Panhandle", counties: "Pensacola, Panama City, Tallahassee",
    fips: ["12033", "12113", "12091", "12131", "12059", "12133", "12005", "12063", "12013", "12045", "12077", "12039", "12037", "12073", "12129", "12065", "12079", "12123"] },
  { id: "FL-jacksonville", name: "Jacksonville area", short: "Jacksonville", counties: "Duval, St. Johns, Clay, Nassau, Baker, Bradford", fips: ["12031", "12109", "12019", "12089", "12003", "12007"] },
  { id: "FL-daytona", name: "Daytona and Lake City", short: "Daytona", counties: "Volusia, Flagler, Putnam and the Suwannee Valley",
    fips: ["12127", "12035", "12107", "12023", "12121", "12047", "12067", "12125"] },
  { id: "FL-gainesville", name: "Gainesville and Ocala", short: "Gainesville", counties: "Alachua, Marion, Lake, Citrus, Hernando, Sumter, Levy, Dixie, Gilchrist",
    fips: ["12001", "12083", "12069", "12017", "12053", "12119", "12075", "12029", "12041"] },
  { id: "FL-orlando", name: "Orlando area", short: "Orlando", counties: "Orange, Seminole, Osceola", fips: ["12095", "12117", "12097"] },
  { id: "FL-space-coast", name: "Space Coast", short: "Space Coast", counties: "Brevard County", fips: ["12009"] },
  { id: "FL-tampa-bay", name: "Tampa Bay", short: "Tampa Bay", counties: "Hillsborough, Pinellas, Pasco", fips: ["12057", "12103", "12101"] },
  { id: "FL-heartland", name: "Heartland", short: "Heartland", counties: "Polk, Highlands, Okeechobee, Hendry, Hardee, DeSoto, Glades",
    fips: ["12105", "12055", "12093", "12051", "12049", "12027", "12043"] },
  { id: "FL-treasure-coast", name: "Treasure Coast", short: "Treasure Coast", counties: "Martin, St. Lucie, Indian River", fips: ["12085", "12111", "12061"] },
  { id: "FL-sarasota", name: "Sarasota and Bradenton", short: "Sarasota", counties: "Sarasota, Manatee, Charlotte", fips: ["12115", "12081", "12015"] },
  { id: "FL-southwest", name: "Southwest Florida", short: "Southwest", counties: "Lee, Collier", fips: ["12071", "12021"] },
  { id: "FL-palm-beach", name: "Palm Beach County", short: "Palm Beach", counties: null, fips: ["12099"] },
  { id: "FL-broward", name: "Broward County", short: "Broward", counties: null, fips: ["12011"] },
  { id: "FL-miami", name: "Miami-Dade and the Keys", short: "Miami", counties: "Miami-Dade, Monroe", fips: ["12086", "12087"] },
];

/** In Florida by address, with nothing that says which part. */
export const FL_UNKNOWN = "FL-unknown";
/** No usable address or phone number. */
export const NOWHERE = "none";
export const ABROAD = "abroad";

const byId = new Map(FLORIDA_AREAS.map((a) => [a.id, a]));
const special: Record<string, [name: string, short: string]> = {
  [FL_UNKNOWN]: ["Florida, area not known", "Florida, not known"], [NOWHERE]: ["Place not known", "Not known"], [ABROAD]: ["Outside the U.S.", "Abroad"],
};

export const areaName = (id: string): string => byId.get(id)?.name ?? special[id]?.[0] ?? (Object.hasOwn(STATES, id) ? STATES[id].name : id);
export const areaShort = (id: string): string => byId.get(id)?.short ?? special[id]?.[1] ?? areaName(id);
export const areaCounties = (id: string): string | null => byId.get(id)?.counties ?? null;
/** "FL" is all of Florida; the rest are the ids above, "none", "abroad" or a state's 2-letter code. */
export const isAreaId = (id: string): boolean => byId.has(id) || Object.hasOwn(special, id) || Object.hasOwn(STATES, id);
/** Is a volunteer placed in `at` inside the area asked for? */
export const inArea = (at: string, asked: string): boolean => at === asked || (asked === "FL" && at.startsWith("FL-"));
/** The state an area is in; null for "none" and "abroad". */
export const stateOf = (id: string): string | null => (id.startsWith("FL") ? "FL" : Object.hasOwn(STATES, id) ? id : null);
