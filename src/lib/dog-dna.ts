// What a dog's DNA report says, typed from the report by staff. One for each dog, linked to its family by the family tree the app
// already keeps. Shared by the Worker (worker/dogs.ts, worker/dog-health.ts) and the pages. No browser or Worker globals here.
//
// The words for a health marker are the ones labs print (AKC DNA + Health and similar reports, read Dec 28 2026). The app never says
// what a marker means for a dog, and never suggests which dogs to breed.

export const MARKER_RESULTS = ["Clear", "Carrier", "Notable", "At risk or affected", "No result"] as const;
export type MarkerResult = (typeof MARKER_RESULTS)[number];
/** Whether the report confirms the parent on record. */
export const PARENT_ANSWERS = ["Confirmed", "Does not match", "Not tested"] as const;
export type ParentAnswer = (typeof PARENT_ANSWERS)[number];

export const BREEDS_MAX = 20;
export const MARKERS_MAX = 100;
export const DNA_TEXT_MAX = 80;
export const REPORT_NUMBER_MAX = 40;

export interface DnaBreed { name: string; percent: number }
export interface DnaMarker { name: string; result: MarkerResult }
/** What a handler sees too. */
export interface DogDna {
  testedOn: string | null;
  lab: string | null;
  breeds: DnaBreed[];
  markers: DnaMarker[];
  /** Coefficient of inbreeding as the report gives it, in percent. */
  inbreeding: number | null;
  /** Staff only: null on the handler's page. */
  staff: { reportNumber: string | null; father: ParentAnswer; mother: ParentAnswer } | null;
}
/** The parents' own reports, and which other relatives have one. */
export interface FamilyDna { sire: DnaMarker[] | null; dam: DnaMarker[] | null; onFile: string[] }

export interface DnaInput { testedOn: string | null; lab: string | null; reportNumber: string | null; breeds: DnaBreed[]; markers: DnaMarker[]; inbreeding: number | null; father: ParentAnswer; mother: ParentAnswer }

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
/** A line for each marker any of the three reports names, with what each says. The dog's own order first. */
export function markerRows(own: DnaMarker[], sire: DnaMarker[] | null, dam: DnaMarker[] | null): { name: string; own: MarkerResult | null; sire: MarkerResult | null; dam: MarkerResult | null }[] {
  const names = new Map<string, string>();
  for (const m of [...own, ...(sire ?? []), ...(dam ?? [])]) if (!names.has(key(m.name))) names.set(key(m.name), m.name);
  const of = (list: DnaMarker[] | null, k: string) => list?.find((m) => key(m.name) === k)?.result ?? null;
  return [...names].map(([k, name]) => ({ name, own: of(own, k), sire: of(sire, k), dam: of(dam, k) }));
}

/** What is wrong with a report about to be saved, or null. */
export function dnaProblem(d: Pick<DnaInput, "breeds" | "markers">): string | null {
  if (!d.breeds.length && !d.markers.length) return "Add at least one breed or health marker from the report.";
  if (d.breeds.reduce((n, b) => n + b.percent, 0) > 101) return "The breeds add up to more than 100%. Check the numbers.";
  const seen = new Set<string>();
  for (const m of d.markers) {
    if (seen.has(key(m.name))) return `${m.name} is listed twice.`;
    seen.add(key(m.name));
  }
  return null;
}
