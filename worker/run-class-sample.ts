// Made-up classes and slides for running a class (/api/run-class) in sample data. The slides are about planning a hike:
// WCF's course material is in Salesforce only and is never put in this repo. Saves last while the dev server runs.

import { sampleDay } from "./member-events";
import { SalesforceError } from "./salesforce";
import type { DeckInput, Slide } from "../src/lib/run-class";

const HOUR = 3_600_000;
/** first: days from today of its first night. zoom: its meeting, and how many of its people have their own link. */
export interface SampleClass { id: string; name: string; status: string; dayTime: string | null; first: number; atTime: boolean; meeting: string | null; people: number; linked: number }
/** Setting up a class (class-setup-sample.ts) adds to these. */
export const CLASSES: SampleClass[] = [
  { id: "a0YSAMPLE000007", name: "Cohort 7 (sample, starts tonight)", status: "Active", dayTime: "Weekly, this evening", first: 0, atTime: true, meeting: "91200000007", people: 9, linked: 8 },
  { id: "a0YSAMPLE000005", name: "Cohort 5 (sample, in progress)", status: "Active", dayTime: "Weekly, evenings", first: -16, atTime: true, meeting: "91200000005", people: 4, linked: 4 },
  { id: "a0YSAMPLE000004", name: "Cohort 4 (January)", status: "Planned", dayTime: "Weekly, evenings", first: 25, atTime: true, meeting: null, people: 1, linked: 0 },
  { id: "a0YSAMPLE000008", name: "Cohort 8 (sample, next week)", status: "Planned", dayTime: "Weekly, evenings", first: 6, atTime: true, meeting: "91200000008", people: 2, linked: 2 },
  { id: "a0YSAMPLE000006", name: "Cohort 6 (sample)", status: "Planned", dayTime: null, first: 95, atTime: false, meeting: null, people: 0, linked: 0 },
];
const MINUTES = 90;
const find = (id: string) => { const c = CLASSES.find((x) => x.id === id); if (!c) throw new SalesforceError("not_found", "no such sample"); return c; };

/** Tonight's sample class always starts within the hour, whatever time the sample is opened. */
function nights(c: SampleClass) {
  const start = Math.ceil((Date.now() + HOUR / 4) / (HOUR / 4)) * (HOUR / 4);
  return Array.from({ length: 7 }, (_, i) => {
    const day = c.first + i * 7, at = start + day * 24 * HOUR;
    const iso = (t: number) => (c.atTime ? new Date(t).toISOString() : null);
    return { week: i + 1, date: sampleDay(day), at: iso(at), opens: iso(at - 2 * HOUR), closes: iso(at + (MINUTES / 60 + 1) * HOUR) };
  });
}

// ── slides ───────────────────────────────────────────────────────────────────

const s = (title: string, text = "", notes = "", more: Partial<Slide> = {}): Slide => ({ title, text, notes, picture: null, whole: false, hidden: false, ...more });
interface Save { id: string; on: string; by: string; title: string; slides: Slide[] }
const pictures = new Map<string, Uint8Array>();
let made = 0;
const newId = (kind: "a0X" | "068") => `${kind}SAMPLE${String(++made).padStart(6, "0")}`;
const save = (daysAgo: number, title: string, slides: Slide[]): Save => ({ id: newId("a0X"), on: new Date(Date.now() - daysAgo * 24 * HOUR).toISOString(), by: "Sample Staff", title, slides });

const HIKE = "068SAMPLE900001";
/** A drawing of two hills and a path. */
const HIKE_B64 =
  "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";
/** Newest first. */
const decks = new Map<number, Save[]>([
  [1, [
    save(3, "Planning a day hike (sample)", [
      s("Planning a day hike", "", "Made-up slides, to show how this works.\nWelcome everyone. Give people two minutes to get their sound working."),
      s("What we'll cover tonight", "Picking a trail\nWhat goes in the pack\n  Water first, then food\nTurning back early is fine", "Read the list out loud once.\nAsk who has hiked in the last year."),
      s("Pick a trail that fits", "Look at the distance and the climb\nCheck when the park closes\nTell someone where you're going", "Pause here for questions.\nIf nobody speaks up, ask what has made a hike harder than they expected.", { picture: HIKE }),
      s("In the pack", "Water\nA snack you like\nA map on paper\nA light, even for a morning hike", "Ask the group what they would add. Write down two or three."),
      s("Spare: hiking with a dog", "Bring water for the dog too\nCheck the trail allows dogs", "Only if there's time.", { hidden: true }),
      s("See you next week", "Try one short walk before then", "Remind everyone about the weekly check.\nStay on for five minutes after."),
    ]),
    save(12, "Planning a day hike (sample)", [s("Planning a day hike"), s("What we'll cover", "Picking a trail\nWhat goes in the pack")]),
  ]],
  [2, [save(3, "Reading a trail map (sample)", [s("Reading a trail map", "", "Made-up slides."), s("The three things to find first", "Where you are\nWhich way is north\nThe scale", "Hold up a paper map."), s("Practice", "Find the shortest way back to the car", "Give them three minutes.")])]],
  [3, [save(9, "Weather (sample)", [s("Weather", "", "Made-up slides."), s("Before you leave", "Check the forecast twice\nPack one more layer", "")])]],
  [4, [save(9, "Hiking with others (sample)", [s("Hiking with others"), s("Agree on a pace", "The slowest person leads", "")])]],
]);
const latest = (week: number): Save | null => decks.get(week)?.[0] ?? null;

export function sampleBoard(id: string | null) {
  const c = id ? find(id) : CLASSES[0];
  return {
    asOf: new Date().toISOString(), today: sampleDay(0), classes: CLASSES.map((x) => ({ id: x.id, name: x.name, status: x.status })),
    cohort: { id: c.id, name: c.name, status: c.status, dayTime: c.dayTime, minutes: MINUTES },
    zoom: { meeting: c.meeting, people: c.people, linked: c.linked, needs: c.atTime ? [] : ["time"] }, nights: nights(c),
    decks: [...decks].map(([week, v]) => ({ week, title: v[0].title, slides: v[0].slides.length, savedOn: v[0].on })),
  };
}
export function sampleZoom(id: string): void {
  const c = find(id);
  if (!c.atTime) throw new SalesforceError("upstream", "salesforce 409", null, { error: "not_ready" });
  if (c.meeting && c.linked === c.people) throw new SalesforceError("upstream", "salesforce 409", null, { error: "already" });
  c.meeting ??= `9120000000${c.id.slice(-1)}`;
  c.linked = c.people;
}
export function sampleStart(id: string) {
  const now = Date.now(), c = find(id);
  if (!nights(c).some((n) => n.opens && n.closes && Date.parse(n.opens) <= now && now < Date.parse(n.closes))) throw new SalesforceError("upstream", "salesforce 409", null, { error: "not_tonight" });
  return { url: `https://zoom.us/s/${c.meeting}?zak=SAMPLE` };
}
export function sampleDeck(week: number, version: string | null) {
  const all = decks.get(week) ?? [], d = version ? all.find((x) => x.id === version) : all[0];
  if (version && !d) throw new SalesforceError("not_found", "no such sample");
  return { week, title: d?.title ?? "", version: all[0]?.id ?? null, savedOn: d?.on ?? null, by: d?.by ?? null, slides: d?.slides ?? [], earlier: all.slice(1).map((x) => ({ id: x.id, on: x.on, by: x.by, slides: x.slides.length })) };
}
export function sampleSave(week: number, v: DeckInput, by: string) {
  if ((latest(week)?.id ?? null) !== v.base) throw new SalesforceError("upstream", "salesforce 409", null, { error: "changed" });
  decks.set(week, [{ id: newId("a0X"), on: new Date().toISOString(), by, title: v.title, slides: v.slides }, ...(decks.get(week) ?? [])].slice(0, 20));
  return sampleDeck(week, null);
}
export function samplePictureSave(bytes: Uint8Array) {
  const id = newId("068");
  pictures.set(id, bytes);
  return { id };
}
export const samplePicture = (id: string): Uint8Array | null => (id === HIKE ? Uint8Array.from(atob(HIKE_B64), (ch) => ch.charCodeAt(0)) : pictures.get(id) ?? null);
