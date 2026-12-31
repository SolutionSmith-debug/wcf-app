// Invented dogs for the staff dog pages, on localhost only (DEV_MOCK=1). It answers in the Apex class WCF_AppDogs' own shape,
// so the same checks run on it as on Salesforce's answer.

import { SAME_HEAT_DAYS } from "./dog-health";
import { mockHasPhoto } from "./dog-photo";
import { SAMPLE_DOG, etToday, sampleEarlierNames } from "./handler-data";
import { SAMPLE_DNA, SAMPLE_DOG_LINES, SAMPLE_DOG_LINES_BEFORE } from "./labs-sample";
import { SalesforceError } from "./salesforce";
import { daysApart, plusDays } from "../src/lib/dog-health";

export class SampleDogNo extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const id = (n: number) => `a0XSAMPLE${String(n).padStart(7, "0")}`;
interface Dog { id: string; name: string; sex: "Male" | "Female"; status: string; ageDays: number; litter: number | null; handler?: { id: string; name: string } }
interface Litter { n: number; name: string; sire: string | null; dam: string | null }
interface Heat { id: string; dog: string; on: string; signs: string[]; note: string | null; seen: boolean; byHandler: string | null }

const MEMBER = { id: "003SAMPLE0000001", name: "Sample Member" }, HANDLER = { id: "003SAMPLE0000002", name: "Sample Handler" };
const DOGS: Dog[] = [
  { id: id(101), name: "Ranger", sex: "Female", status: "Placed", ageDays: 1500, litter: 1, handler: MEMBER },
  { id: id(102), name: "Scout", sex: "Male", status: "Placed", ageDays: 1300, litter: null, handler: HANDLER },
  { id: id(9001), name: "Luna", sex: "Female", status: "Placed", ageDays: 1210, litter: 2, handler: HANDLER },
  { id: id(9002), name: "Bear", sex: "Male", status: "Placed", ageDays: 1210, litter: 2 },
  { id: id(9003), name: "Sage", sex: "Female", status: "In Training", ageDays: 1210, litter: 2 },
  { id: id(9004), name: "Rex", sex: "Male", status: "In Training", ageDays: 800, litter: 3 },
  { id: id(9005), name: "Juniper", sex: "Female", status: "In Training", ageDays: 420, litter: 4 },
  { id: id(9006), name: "Cooper", sex: "Male", status: "In Training", ageDays: 420, litter: 4 },
  { id: id(9010), name: "Duke", sex: "Male", status: "Retired", ageDays: 3300, litter: null },
  { id: id(9011), name: "Nova", sex: "Female", status: "Retired", ageDays: 2900, litter: 5 },
  { id: id(9012), name: "Willow", sex: "Female", status: "Available", ageDays: 2100, litter: null },
  { id: id(9013), name: "Atlas", sex: "Male", status: "Available", ageDays: 1900, litter: null },
  { id: id(9014), name: "Titan", sex: "Male", status: "Retired", ageDays: 4600, litter: null },
  { id: id(9015), name: "Freya", sex: "Female", status: "Retired", ageDays: 4500, litter: null },
];
const litters: Litter[] = [
  { n: 1, name: "Sample Litter A", sire: null, dam: null },
  { n: 2, name: "Sample Litter B", sire: id(9010), dam: id(9011) },
  { n: 3, name: "Sample Litter C", sire: id(9010), dam: id(9012) },
  { n: 4, name: "Sample Litter D", sire: id(9013), dam: id(9001) },
  { n: 5, name: "Sample Litter E", sire: id(9014), dam: id(9015) },
];
let kept: Heat[] | null = null, seq = 9300;
/** Made on the first request: a deployed Worker has no clock while it loads. */
function heats(): Heat[] {
  const ago = (n: number) => plusDays(etToday(), -n);
  return (kept ??= [
    { id: id(9101), dog: id(9001), on: ago(1), signs: ["Bleeding"], note: "Started this morning.", seen: false, byHandler: HANDLER.name },
    { id: id(9102), dog: id(9001), on: ago(199), signs: ["Bleeding", "Swelling"], note: null, seen: true, byHandler: HANDLER.name },
    { id: id(9103), dog: id(101), on: ago(188), signs: ["Bleeding", "Swelling"], note: null, seen: true, byHandler: MEMBER.name },
    { id: id(9104), dog: id(101), on: ago(386), signs: [], note: null, seen: true, byHandler: null },
    { id: id(9105), dog: id(9003), on: ago(120), signs: ["Swelling"], note: null, seen: true, byHandler: null },
    { id: id(9106), dog: id(9012), on: ago(262), signs: [], note: null, seen: true, byHandler: null },
  ]);
}

/** Invented reports, kept as staff would save them. */
const none = { father: "Not tested", mother: "Not tested", reportNumber: null };
const dna = new Map<string, Record<string, unknown>>([
  [id(9001), { ...SAMPLE_DNA, reportNumber: "SAMPLE-0001", father: "Confirmed", mother: "Confirmed" }],
  [id(9010), { ...SAMPLE_DNA, ...none, reportNumber: "SAMPLE-0002", inbreeding: 3, markers: [{ name: "Sample marker A", result: "Carrier" }, { name: "Sample marker B", result: "Clear" }] }],
  [id(9003), { ...SAMPLE_DNA, ...none, reportNumber: "SAMPLE-0003", father: "Does not match" }],
]);
const markersOf = (x: unknown) => dna.get(String(x))?.markers ?? null;

const find = (x: unknown) => DOGS.find((d) => d.id === x);
const facts = (d: Dog) => ({ id: d.id, name: d.id === SAMPLE_DOG.id ? SAMPLE_DOG.name : d.name, sex: d.sex, status: d.status, breed: "Belgian Malinois", bornOn: plusDays(etToday(), -d.ageDays) });
const node = (x: unknown) => { const d = find(x); return d ? facts(d) : null; };
const litterOf = (d: Dog) => litters.find((l) => l.n === d.litter) ?? null;
const parentsOf = (d: Dog) => { const l = litterOf(d); return { litterId: l && id(9700 + l.n), sireId: l?.sire, damId: l?.dam }; };
const heatsOf = (x: string) => heats().filter((h) => h.dog === x).sort((a, b) => b.on.localeCompare(a.on));

export const mockDogs = (): Record<string, unknown> => ({
  mayChange: true,
  dogs: [...DOGS].sort((a, b) => a.name.localeCompare(b.name))
    .map((d) => ({ ...facts(d), handlerId: d.handler?.id, handlerName: d.handler?.name, litter: litterOf(d)?.name, ...parentsOf(d), heats: heatsOf(d.id) })),
});

function family(d: Dog): Record<string, unknown> {
  const l = litterOf(d);
  const parent = (x: string | null | undefined) => {
    const p = find(x), up = p && litterOf(p);
    return p ? { ...facts(p), sire: node(up?.sire), dam: node(up?.dam) } : null;
  };
  const shares = (o: Litter) => !!l && ((!!l.sire && o.sire === l.sire) || (!!l.dam && o.dam === l.dam));
  const siblings = DOGS.flatMap((x) => {
    const o = litterOf(x);
    if (x.id === d.id || !l || !o || !(o === l || shares(o))) return [];
    return [{ ...facts(x), kin: o === l ? "littermate" : l.sire && l.dam && o.sire === l.sire && o.dam === l.dam ? "full" : "half" }];
  });
  const childrenOf = (ids: string[]) => DOGS.filter((x) => { const o = litterOf(x); return !!o && [o.sire, o.dam].some((p) => !!p && ids.includes(p)); });
  const puppies = childrenOf([d.id]);
  return {
    litter: l && { name: l.name, bornOn: facts(d).bornOn }, sire: parent(l?.sire), dam: parent(l?.dam), siblings,
    puppies: puppies.map((p) => { const o = litterOf(p)!, other = find(o.sire === d.id ? o.dam : o.sire); return { ...facts(p), withId: other?.id, withName: other?.name }; }),
    grandpuppies: childrenOf(puppies.map((p) => p.id)).map(facts),
  };
}

export function mockDog(x: string): Record<string, unknown> | null {
  const d = find(x);
  if (!d) return null;
  const today = etToday();
  const paper = (n: number, category: string, ago: number, more: Record<string, unknown> = {}) => ({ id: id(9500 + n), category, takenOn: plusDays(today, -ago), handlerName: d.handler?.name, documentId: `069SAMPLE${String(9500 + n).padStart(7, "0")}`, tests: [], ...more });
  return {
    ...facts(d), photo: mockHasPhoto(d.id), chip: "985000000000000", programId: `WCF-${d.id.slice(-4)}`, earlierNames: d.id === SAMPLE_DOG.id ? sampleEarlierNames.join("\n") : null, mayChange: true, family: family(d),
    dna: dna.get(d.id) ?? null, familyDna: { sire: markersOf(litterOf(d)?.sire), dam: markersOf(litterOf(d)?.dam), onFile: [...dna.keys()] },
    handlers: d.handler ? [{ personId: d.handler.id, name: d.handler.name, status: "Active", on: plusDays(today, -300), now: true }] : [],
    heats: heatsOf(d.id).map((h) => ({ ...h, byStaff: h.byHandler === null })),
    papers: d.handler ? [
      paper(1, "Lab result", 40, { tests: SAMPLE_DOG_LINES }),
      paper(5, "Lab result", 400, { tests: SAMPLE_DOG_LINES_BEFORE }),
      paper(2, "Vaccination record", 345, { dueFor: "Rabies", dueOn: plusDays(today, 20) }),
      paper(3, "License or registration", 380, { dueFor: "County license", dueOn: plusDays(today, -3) }),
      paper(4, "Travel form", 60, { note: "Flight in the fall" }),
    ] : [],
  };
}

/** Every sample dog that is with a handler has the same two invented papers. */
export const mockDogLabs = (): Record<string, unknown> => ({
  rows: DOGS.filter((d) => d.handler).flatMap((d) => (mockDog(d.id)!.papers as Record<string, unknown>[]).filter((p) => p.category === "Lab result").map((p): Record<string, unknown> => ({ ...p, dogId: d.id, dogName: d.name })))
    .sort((a, b) => String(b.takenOn).localeCompare(String(a.takenOn))).map((p, i) => ({ ...p, id: id(8000 + i) })),
});

export function mockDogChange(path: string, b: Record<string, unknown>): Record<string, unknown> {
  const gone = () => new SalesforceError("not_found", "not found");
  if (path === "/heat") {
    const d = find(b.dog);
    if (!d) throw gone();
    if (d.sex === "Male") throw new SampleDogNo("male_dog");
    if (heatsOf(d.id).some((h) => Math.abs(daysApart(h.on, String(b.on))) < SAME_HEAT_DAYS)) throw new SampleDogNo("already_marked");
    heats().push({ id: id(seq++), dog: d.id, on: String(b.on), signs: b.signs as string[], note: b.note as string | null, seen: true, byHandler: null });
    return mockDog(d.id)!;
  }
  if (path === "/parents") {
    const d = find(b.dog), sire = b.sire === null ? null : find(b.sire), dam = b.dam === null ? null : find(b.dam);
    if (!d || sire === undefined || dam === undefined) throw gone();
    if (sire?.sex === "Female" || dam?.sex === "Male") throw new SampleDogNo("wrong_sex");
    // Nobody can be their own ancestor: walk up from the new parents.
    const mine = DOGS.filter((x) => x === d || (d.litter !== null && x.litter === d.litter));
    for (let look = [sire, dam]; look.length;) {
      if (look.some((x) => x && mine.includes(x))) throw new SampleDogNo("own_family");
      look = look.flatMap((x) => { const l = x && litterOf(x); return l ? [find(l.sire) ?? null, find(l.dam) ?? null] : []; });
    }
    let l = litterOf(d);
    if (!l) {
      l = { n: seq++, name: `${d.name} litter`, sire: null, dam: null };
      litters.push(l);
      d.litter = l.n;
    }
    l.sire = sire?.id ?? null;
    l.dam = dam?.id ?? null;
    return mockDog(d.id)!;
  }
  if (path === "/dna" || path === "/dna/remove") {
    const d = find(b.dog);
    if (!d) throw gone();
    if (path === "/dna") dna.set(d.id, b);
    else dna.delete(d.id);
    return mockDog(d.id)!;
  }
  const h = heats().find((x) => x.id === b.heat);
  if (!h) throw gone();
  if (path === "/heat/seen") h.seen = true;
  else heats().splice(heats().indexOf(h), 1);
  return mockDog(h.dog)!;
}
