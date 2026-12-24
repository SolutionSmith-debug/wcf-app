// Made-up money figures and sponsorships for local development with DEV_MOCK=1 (localhost only). The dogs, people,
// amounts and events here are invented; none of these figures are WCF's. The staff page changes them the way Salesforce
// would (WCF_AppDonorPages) and refuses what it refuses, and the sample donor pages read the result.

import { isSampleSupporter } from "./member-me";
import {
  MEDIA_MAX, type DogChoice, type EventChoice, type MediaKind, type FundPart, type ListingInput, type Refusal, type ReportInput, type Stopped,
} from "../src/lib/donor-pages";

export class SampleStop extends Error {
  constructor(readonly code: Refusal | "not_found") {
    super(code);
  }
}

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const ymd = (ms: number) => iso(ms).slice(0, 10);
const version = (o: unknown): string => {
  let h = 2166136261;
  for (const ch of JSON.stringify(o)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return `sample${(h >>> 0).toString(16).padStart(8, "0")}`;
};

// ── where the money goes ─────────────────────────────────────────────────────

interface Report extends ReportInput { id: string; status: "Draft" | "Published"; approval: string | null; publishedAt: string | null; publishedBy: string | null }
const YEAR = new Date().getUTCFullYear();
const sampleParts = (n: number): FundPart[] => [
  { part: "Programs", amount: 180_000 * n, text: "Raising and training service dogs, the Resiliency Program, and events that bring veterans and first responders together.",
    lines: [{ label: "Dog care, training and vet bills", amount: 92_000 * n }, { label: "Classes and retreats", amount: 51_500 * n }, { label: "Travel", amount: 14_000 * n }] },
  { part: "Administration", amount: 21_000 * n, text: "Accounting, insurance and the tools the office runs on.", lines: [] },
  { part: "Fundraising", amount: 49_000 * n, text: "Putting on the events that raise most of what WCF spends.", lines: [{ label: "Event costs", amount: 49_000 * n }] },
];
const report = (id: string, year: number, n: number, on: boolean): Report => ({
  id, period: String(year), starts: `${year}-01-01`, ends: `${year}-12-31`, source: `Sample figures for ${year}, not WCF's`, link: "https://example.org/sample-return", parts: sampleParts(n),
  status: on ? "Published" : "Draft", approval: on ? "Sample note: approved by the sample treasurer" : null, publishedAt: on ? iso(Date.now() - 9 * DAY) : null, publishedBy: on ? "Morgan Sample" : null,
});
const reports: Report[] = [report("a0RSAMPLE000003", YEAR, 1.4, false), report("a0RSAMPLE000002", YEAR - 1, 1.2, true), report("a0RSAMPLE000001", YEAR - 2, 1, true)];

const words = ({ period, starts, ends, source, link, parts }: Report): ReportInput => ({ period, starts, ends, source, link, parts });
const reportOut = (r: Report) => ({ ...r, version: version(words(r)) });
const byDate = () => [...reports].sort((a, b) => (b.ends ?? "").localeCompare(a.ends ?? ""));
export const sampleFunds = () => ({ asOf: iso(Date.now()), reports: byDate().map(reportOut) });

function takeReport(id: string, v: unknown, status: Report["status"]): Report {
  const r = reports.find((x) => x.id === id);
  if (!r) throw new SampleStop("not_found");
  if (r.status !== status || version(words(r)) !== v) throw new SampleStop("changed");
  return r;
}
export function sampleReportChange(path: string, b: Record<string, unknown>, by: string): unknown {
  const id = typeof b.id === "string" ? b.id : null;
  if (path === "/funds/save") {
    const { period, starts, ends, source, link, parts } = b as unknown as ReportInput;
    const next = { period, starts, ends, source, link, parts };
    if (id) return { report: reportOut(Object.assign(takeReport(id, b.version, "Draft"), next)) };
    const r: Report = { ...next, id: `a0RSAMPLE1${String(reports.length + 1).padStart(5, "0")}`, status: "Draft", approval: null, publishedAt: null, publishedBy: null };
    reports.push(r);
    return { report: reportOut(r) };
  }
  if (path === "/funds/publish") {
    const r = takeReport(id!, b.version, "Draft");
    if (reports.some((x) => x.status === "Published" && x.starts === r.starts && x.ends === r.ends)) throw new SampleStop("same_period");
    return { report: reportOut(Object.assign(r, { status: "Published", approval: b.approval, publishedAt: iso(Date.now()), publishedBy: by })) };
  }
  if (path === "/funds/takedown") return { report: reportOut(Object.assign(takeReport(id!, b.version, "Published"), { status: "Draft" })) };
  const r = takeReport(id!, b.version, "Draft");
  if (r.publishedAt) throw new SampleStop("was_published");
  reports.splice(reports.indexOf(r), 1);
  return { removed: true };
}

// ── sponsorships ─────────────────────────────────────────────────────────────

const DOGS: (DogChoice & { born: string })[] = [
  { id: "a0DSAMPLE000001", name: "Sample Juniper", sex: "Female", breed: "Belgian Malinois", stage: "In Training", born: ymd(Date.now() - 430 * DAY) },
  { id: "a0DSAMPLE000002", name: "Sample Moss", sex: "Male", breed: "German Shepard", stage: "In Kennel", born: ymd(Date.now() - 200 * DAY) },
  { id: "a0DSAMPLE000003", name: "Sample Fern", sex: "Female", breed: "Unknown", stage: "Intake", born: ymd(Date.now() - 95 * DAY) },
];
/** Matched with someone since its listing opened. */
const MATCHED = { id: "a0DSAMPLE000004", name: "Sample Ridge", sex: "Male", breed: "Dutch Shepherd", stage: "In Training", born: ymd(Date.now() - 800 * DAY) };
const EVENTS: EventChoice[] = [
  { id: "701SAMPLE000001AAA", name: "Operation Resilient Pantry", start: ymd(Date.now() + 18 * DAY) },
  { id: "701SAMPLE000002AAA", name: "Meals That Matter", start: ymd(Date.now() + 46 * DAY) },
];
const PLANS = "WCF uses the gift for the other dogs in the program.";

interface Listing extends ListingInput {
  id: string; code: string; status: "Draft" | "Open" | "Closed"; newsOn: string | null; online: number; supporter: number; openedAt: string | null; openedBy: string | null;
}
const listing = (n: number, v: Partial<Listing> & Pick<Listing, "kind" | "title">): Listing => ({
  id: `a0SSAMPLE${String(n).padStart(6, "0")}`, code: `SP-${String(n).padStart(4, "0")}`, status: "Open", story: null, purpose: null, fallback: PLANS, goal: null, other: null, ends: null, news: null,
  newsOn: null, dog: null, event: null, online: 0, supporter: 0, openedAt: iso(Date.now() - 20 * DAY), openedBy: "Morgan Sample", ...v,
});
const listings: Listing[] = [
  listing(1, { kind: "Dog", title: "Juniper", dog: DOGS[0].id, goal: 6000, online: 2350, other: 500, supporter: 150, news: "Juniper passed her first public access practice at a hardware store this week.", newsOn: ymd(Date.now() - 4 * DAY),
    story: "Juniper is learning to work calmly around carts, crowds and loud noises. She already knows 14 commands and has never met a tennis ball she didn't like.", purpose: "Juniper's food, vet care, equipment and training" }),
  listing(2, { kind: "Dog", title: "Moss", dog: DOGS[1].id, goal: 6000, online: 400,
    story: "Moss is new to training. He spends his mornings on leash work and his afternoons asleep in the sun.", purpose: "Moss's food, vet care, equipment and training" }),
  listing(3, { kind: "Event", title: "Dinner for 40", event: EVENTS[1].id, goal: 1500, online: 975, fallback: "If the event can't go ahead, WCF uses the gift for its next event for veterans and first responders.",
    story: "A sit-down meal for veterans, first responders and their families. $25 covers one seat.", purpose: "Food, tables and the room for the meal" }),
  listing(4, { kind: "Item", title: "Training vests", goal: 800, online: 800, fallback: "Anything over the goal goes to other equipment for the dogs.",
    story: "Ten vests, so each dog in training has one that fits.", purpose: "Ten service-dog-in-training vests" }),
  listing(5, { kind: "Dog", title: "Ridge", dog: MATCHED.id, goal: 6000, online: 3100, supporter: 75, news: "Ridge finished his training. Thank you for helping him get there.", newsOn: ymd(Date.now() - 12 * DAY),
    story: "Ridge is steady, serious and very good at finding his own leash.", purpose: "Ridge's food, vet care, equipment and training" }),
  listing(7, { kind: "Program", title: "Resiliency Program", goal: 12000, online: 8240, other: 1500, fallback: "WCF uses the gift for its other programs for veterans and first responders.", news: "The winter class starts in January, and every seat is taken.", newsOn: ymd(Date.now() - 2 * DAY),
    story: "Seven weeks of evening classes for veterans and first responders. Taking part is free.", purpose: "Instructors, workbooks and class materials" }),
  listing(6, { kind: "Item", title: "A whelping kit", status: "Draft", fallback: null, openedAt: null, openedBy: null, story: "Everything needed for the first two weeks with a new litter." }),
];
const photos = new Map<string, Uint8Array>();

// Photos and videos of what gifts pay for. The sample starts with none: add some on the staff page.
interface Media { id: string; listing: string; kind: MediaKind; caption: string; on: string; key: string | null; type: string | null; jpeg: Uint8Array }
const media: Media[] = [];
const findMedia = (id: string) => media.find((m) => m.id === id);
const mediaOf = (l: Listing, donor: boolean) => media.filter((m) => m.listing === l.id)
  .map(({ id, kind, caption, on, key, type }) => ({ id, kind, caption, on, ...(donor ? { key, type } : {}) }));

export function sampleMediaRoom(listing: string, kind: MediaKind = "video"): unknown {
  if (!listings.some((l) => l.id === listing)) throw new SampleStop("not_found");
  if (media.filter((m) => m.listing === listing && m.kind === kind).length >= (kind === "photo" ? MEDIA_MAX.photos : MEDIA_MAX.videos)) throw new SampleStop("media_full");
  return { room: true };
}
export function sampleMediaAdd(m: Pick<Media, "listing" | "kind" | "caption" | "key" | "type">, jpeg: Uint8Array): unknown {
  sampleMediaRoom(m.listing, m.kind);
  media.unshift({ listing: m.listing, kind: m.kind, caption: m.caption, key: m.key, type: m.type, id: `a0MSAMPLE${String(Date.now() % 1e6).padStart(6, "0")}`, on: ymd(Date.now()), jpeg });
  return { listing: staffView(listings.find((l) => l.id === m.listing)!) };
}
export const sampleMediaPhoto = (id: string): Uint8Array | null => findMedia(id)?.jpeg ?? null;
export function sampleMediaVideo(id: string): unknown {
  const m = findMedia(id);
  if (!m?.key) throw new SampleStop("not_found");
  return { key: m.key, type: m.type };
}
export function sampleMediaRemove(id: string): unknown {
  const m = findMedia(id);
  if (!m) throw new SampleStop("not_found");
  media.splice(media.indexOf(m), 1);
  return { listing: staffView(listings.find((l) => l.id === m.listing)!), key: m.key };
}

const toward = (l: Listing) => l.online + (l.other ?? 0);
const given = (l: Listing) => l.online > 0 || (l.other ?? 0) > 0;
function stopped(l: Listing): Stopped | null {
  if (l.dog === MATCHED.id) return "dog_matched";
  if (l.kind === "Event" && l.event && !EVENTS.some((e) => e.id === l.event)) return "event_off";
  if (l.ends && l.ends < ymd(Date.now())) return "ended";
  return l.goal && toward(l) >= l.goal ? "funded" : null;
}
const listingVersion = (l: Listing) => version([l.status, l.kind, l.title, l.story, l.purpose, l.fallback, l.goal, l.other, l.ends, l.news, l.dog, l.event]);
function view(l: Listing) {
  const d = [...DOGS, MATCHED].find((x) => x.id === l.dog), e = EVENTS.find((x) => x.id === l.event);
  return {
    code: l.code, kind: l.kind, title: l.title, story: l.story, purpose: l.purpose, fallback: l.fallback, goal: l.goal, raised: toward(l), ends: l.ends, news: l.news, newsOn: l.newsOn, photo: photos.has(l.id),
    dog: d ? { sex: d.sex, breed: d.breed, born: d.born, stage: d.stage } : null, event: e ? { start: e.start, end: e.start } : null,
  };
}
const staffView = (l: Listing) => ({
  ...view(l), media: mediaOf(l, false), id: l.id, version: listingVersion(l), status: l.status, stopped: stopped(l), locked: given(l), other: l.other, dogId: l.dog, dogName: [...DOGS, MATCHED].find((x) => x.id === l.dog)?.name ?? null,
  eventId: l.event, eventName: EVENTS.find((x) => x.id === l.event)?.name ?? null, openedAt: l.openedAt, openedBy: l.openedBy,
});
export const sampleSponsors = () => ({ asOf: iso(Date.now()), listings: listings.map(staffView), dogs: DOGS.map(({ id, name, sex, breed, stage }) => ({ id, name, sex, breed, stage })), events: EVENTS });

function takeListing(id: unknown, v: unknown): Listing {
  const l = listings.find((x) => x.id === id);
  if (!l) throw new SampleStop("not_found");
  if (listingVersion(l) !== v) throw new SampleStop("changed");
  return l;
}
export function sampleListingChange(path: string, b: Record<string, unknown>, by: string): unknown {
  if (path === "/sponsors/save") {
    const { kind, title, story, purpose, fallback, goal, other, ends, news, dog, event } = b as unknown as ListingInput;
    const next = { kind, title, story, purpose, fallback, goal, other, ends, news, dog, event };
    const old = b.id ? takeListing(b.id, b.version) : null;
    if (old && given(old) && (old.kind !== kind || old.purpose !== purpose || old.fallback !== fallback || old.dog !== dog || old.event !== event)) throw new SampleStop("has_gifts");
    const newsOn = !news ? null : old && old.news === news ? old.newsOn : ymd(Date.now());
    if (old) return { listing: staffView(Object.assign(old, next, { newsOn })) };
    const l = listing(listings.length + 1, { ...next, newsOn, status: "Draft", openedAt: null, openedBy: null });
    listings.unshift(l);
    return { listing: staffView(l) };
  }
  const l = takeListing(b.id, b.version), opening = path === "/sponsors/open";
  if ((l.status === "Open") === opening) throw new SampleStop("changed");
  if (!opening) return { listing: staffView(Object.assign(l, { status: "Closed" })) };
  if (!l.story || !l.purpose || !l.fallback) throw new SampleStop("not_ready");
  const why = stopped(l);
  if (why) throw new SampleStop(why);
  if (l.dog && listings.some((x) => x !== l && x.dog === l.dog && x.status === "Open")) throw new SampleStop("dog_listed");
  return { listing: staffView(Object.assign(l, { status: "Open", openedAt: iso(Date.now()), openedBy: by })) };
}

export function samplePhoto(id: string): Uint8Array | null {
  return photos.get(id) ?? null;
}
export function samplePhotoChange(id: string, jpeg: Uint8Array | null): void {
  if (!listings.some((l) => l.id === id)) throw new SampleStop("not_found");
  if (jpeg) photos.set(id, jpeg); else photos.delete(id);
}

// ── what a sample donor reads ────────────────────────────────────────────────

export const sampleImpact = (contactId: string) => ({ contactId, reports: byDate().filter((r) => r.status === "Published").map(words) });
/** The sample supporter has given to two of them; everyone else to none. */
export function sampleSponsor(contactId: string): Record<string, unknown> {
  // Six months of $25 for Juniper, and a second monthly gift for wherever it is needed.
  const monthly = [{ amount: 25, since: ymd(Date.now() - 160 * DAY), last: ymd(Date.now() - 8 * DAY), given: 150, code: "SP-0001" }, { amount: 40, since: ymd(Date.now() - 70 * DAY), last: ymd(Date.now() - 9 * DAY), given: 120, code: null }];
  return {
    contactId, monthly: isSampleSupporter(contactId) ? monthly : [],
    listings: listings.filter((l) => l.status !== "Draft").flatMap((l) => {
      const mine = isSampleSupporter(contactId) ? l.supporter : 0, why = stopped(l), up = l.status === "Open";
      const state = up && !why ? "open" : up && why === "funded" ? "funded" : "closed";
      return state === "closed" && !mine ? [] : [{ ...view(l), media: mediaOf(l, true), id: l.id, state, mine }];
    }),
  };
}
