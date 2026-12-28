// A made-up event plan for local sample-data mode (DEV_MOCK=1 on localhost). Nobody here is real, and it is all kept only
// until the dev server restarts. Behaves like WCF_AppEventPlan closely enough to click through every screen.

import type { LargeDetails, LargeSave, MyCard, PlanFileType, PlanGuest, PlanPart, PlanSave } from "../src/lib/event-plan";
import { sampleChecked } from "./event-checklist-sample";
import { SAMPLE_EVENTS, SAMPLE_PEOPLE, SAMPLE_SIGNUPS, sampleEv } from "./event-signups";
import { sampleDay } from "./member-events";
import { SAMPLE_JPEG } from "./photo-data";

export class PlanStop extends Error { constructor(readonly code: string) { super(code); } }

type Guest = Omit<PlanGuest, "state" | "name"> & { name: string | null; here: boolean };
interface Plan {
  /** The large event it is part of. */
  large: string | null;
  notes: string | null; shown: boolean; tables: { id: string; name: string; seats: number | null }[]; guests: Guest[];
  roles: Record<string, unknown>[]; costs: (Record<string, unknown> & { id: string })[]; income: (Record<string, unknown> & { id: string })[]; files: { id: string; on: string | null; name: string; type: PlanFileType; bytes: Uint8Array }[];
  came: Set<string>; added: string[];
}
let seq = 100;
const newId = (kind: string) => `${kind}SAMPLE${String(++seq).padStart(6, "0")}`;
const person = (n: string) => `003SAMPLE0000${n}`;
const DINNER = "701SAMPLE000008AAA", GOLF = "701SAMPLE000007AAA";
const RECEPTION = "701SAMPLE000012AAA", GALA = "701SAMPLE000013AAA", BREAKFAST = "701SAMPLE000014AAA", WEEKEND = "a6PSAMPLE000001", LAST_YEAR = "a6PSAMPLE000002";
const CATEGORIES = ["Venue", "Food and drinks", "Entertainment", "Printing and signs", "Supplies and decorations", "Travel and lodging", "Prizes and auction items", "Staff and contractors", "Other"];

const none = (): Plan => ({ large: null, notes: null, shown: false, tables: [], guests: [], roles: [], costs: [], income: [], files: [], came: new Set(), added: [] });
const guest = (who: string | null, name: string | null, tableId: string | null, seat: number | null, more: Partial<Guest> = {}): Guest =>
  ({ id: newId("a6G"), personId: who, name, tableId, seat, headline: null, bio: null, sharing: "Not answered", answeredOn: null, answeredIn: null, here: false, ...more });

const plans = new Map<string, Plan>();
function planOf(event: string): Plan {
  if (!SAMPLE_EVENTS.some((e) => e.id === event)) throw new PlanStop("not_found");
  let p = plans.get(event);
  if (p) return p;
  p = none();
  if (event === GALA) {
    const [t1, t2] = ["a6TSAMPLE000001", "a6TSAMPLE000002"], said = { sharing: "Share" as const, answeredOn: sampleDay(-6), answeredIn: "App" as const };
    p.shown = true;
    p.tables = [{ id: t1, name: "Table 1", seats: 6 }, { id: t2, name: "Table 2", seats: 6 }];
    p.guests = [
      guest(person("101"), null, t1, 1, { ...said, headline: "Volunteer lead, Sample Bakery owner", bio: "Runs a small bakery and has helped at the pantry for three years. Ask about sourdough." }),
      guest(person("104"), null, t1, 2, { ...said, answeredIn: "Told staff", headline: "Owner, Sample Outdoor Gear", bio: "Makes backpacks by hand and gives gear to our hikes." }),
      guest(person("102"), null, t1, 3, { headline: "Retired firefighter", bio: "Twenty years with a sample fire department." }),
      guest(null, "Guest of Avery", t1, 4),
      guest(person("107"), null, t2, 1, { ...said, sharing: "Keep private" }),
      guest(person("108"), null, t2, 2, { ...said, headline: "Teacher", bio: "Teaches science and brings the best stories." }),
    ];
    p.roles = [
      { id: "a6RSAMPLE000002", kind: "In charge", job: "Door and check-in", name: "Blake Example", phone: null, note: "Starts at 5:30 PM" },
      { id: "a6RSAMPLE000003", kind: "In charge", job: "Photos", name: "Sample Trainer", phone: null, note: null },
      { id: "a6RSAMPLE000006", kind: "Contact", job: "Band", name: "The Sample Trio", phone: "(555) 010-0162", note: "Sets up at 4 PM" },
    ];
    p.costs = [["Venue", "Ballroom, deposit", "Sample Harbor Hotel", 3500, -20], ["Food and drinks", "Dinner, first half", "Sample Harbor Hotel", 4860, -12], ["Entertainment", "Band, deposit", "The Sample Trio", 600, -9]]
      .map(([category, what, vendor, amount, on], i) => ({ id: `a6CSAMPLE00003${i}`, category, what, vendor, amount, on: sampleDay(on as number), by: "Sample Coordinator" }));
    p.income = [{ id: "a6ISAMPLE000002", what: "Table sponsors", amount: 5000, on: sampleDay(-8) }];
    p.files = [{ id: "069SAMPLE000803", on: "a6CSAMPLE000030", name: "Ballroom deposit receipt", type: "jpg", bytes: SAMPLE_JPEG() }];
  }
  if (event === RECEPTION) p.costs = [{ id: "a6CSAMPLE000040", category: "Food and drinks", what: "Snacks and soft drinks", vendor: "Sample Catering", amount: 720, on: sampleDay(-3), by: "Sample Coordinator" }];
  if (event === RECEPTION) p.roles = [{ id: "a6RSAMPLE000007", kind: "In charge", job: "Welcome table and name tags", name: "Devon Madeup", phone: null, note: null }];
  if ([RECEPTION, GALA, BREAKFAST].includes(event)) p.large = WEEKEND;
  if (event === DINNER) {
    p.came = new Set([person("101")]);
    p.costs = [
      { id: "a6CSAMPLE000001", category: "Food and drinks", what: "Dinner for 12", vendor: "Sample Grill", amount: 684.5, on: sampleDay(-1), by: "Sample Coordinator" },
      { id: "a6CSAMPLE000002", category: "Printing and signs", what: "Name tags", vendor: "Sample Print Shop", amount: 38.2, on: sampleDay(-4), by: "Sample Coordinator" },
    ];
    p.files = [{ id: "069SAMPLE000801", on: "a6CSAMPLE000002", name: "Name tags receipt", type: "jpg", bytes: SAMPLE_JPEG() }, { id: "069SAMPLE000802", on: null, name: "The room", type: "jpg", bytes: SAMPLE_JPEG() }];
  }
  if (event === GOLF) {
    p.costs = [["Venue", "Course and carts", "Sample Golf Club", 4200], ["Food and drinks", "Breakfast and lunch", "Sample Catering", 1875.4], ["Prizes and auction items", "Trophies", "Sample Awards", 312.75], ["Printing and signs", "Hole signs", "Sample Print Shop", 268]]
      .map(([category, what, vendor, amount], i) => ({ id: `a6CSAMPLE00002${i}`, category, what, vendor, amount, on: sampleDay(-60 + i), by: "Sample Coordinator" }));
    p.income = [{ id: "a6ISAMPLE000001", what: "Raffle, cash", amount: 940, on: sampleDay(-58) }];
  }
  plans.set(event, p);
  return p;
}

const nameOf = (id: string) => SAMPLE_PEOPLE.find((x) => x.id === id)?.name ?? "Sample Person";
const filesOn = (p: Plan, x: string | null) => p.files.filter((f) => f.on === x).map(({ id, name, type }) => ({ id, name, type }));
const receivedFor = (event: string) => (event === GOLF ? { event: 9600, gift: 1250, part: 0, grant: 0, unsure: 300 } : event === GALA ? { event: 6750, gift: 1000, part: 0, grant: 0, unsure: 150 } : {});
export function samplePlan(event: string) {
  const p = planOf(event), e = SAMPLE_EVENTS.find((x) => x.id === event)!, rows = SAMPLE_SIGNUPS.filter((s) => s.e === event);
  const stateOf = (who: string) => (p.came.has(who) ? "came" : rows.find((r) => r.p === who)?.state ?? "signed_up");
  const on = [...new Set([...rows.map((r) => r.p), ...p.added])], n = (s: string) => on.filter((w) => stateOf(w) === s).length;
  return {
    today: sampleDay(0), event: sampleEv(e), large: p.large && largeMap().get(p.large) ? { id: p.large, name: largeMap().get(p.large)!.head.name } : null, notes: p.notes, shown: p.shown, tables: p.tables, roles: p.roles, categories: CATEGORIES, pictures: filesOn(p, null),
    guests: p.guests.map((g) => ({ ...g, name: g.personId ? nameOf(g.personId) : g.name, state: g.personId ? stateOf(g.personId) : g.here ? "came" : "signed_up" })),
    people: on.filter((w) => !["canceled", "invited"].includes(stateOf(w)) && !p.guests.some((g) => g.personId === w)).map((w) => ({ personId: w, name: nameOf(w), state: stateOf(w) })),
    costs: p.costs.map((c) => ({ ...c, files: filesOn(p, c.id) })),
    counts: { signedUp: n("signed_up") + n("came") + n("no_show"), came: n("came") + p.guests.filter((g) => !g.personId && g.here).length, noShow: n("no_show"), canceled: n("canceled"), hours: rows.reduce((a, r) => a + (r.hours ?? 0), 0) },
    heard: event === GOLF ? [{ name: "Friend or family", people: 1 }] : on.length ? [{ name: "Friend or family", people: 2 }, { name: "Social media", people: 1 }, { name: "Radio", people: 1 }] : [],
    states: event === GOLF ? [{ name: "FL", people: 2 }] : on.length ? [{ name: "FL", people: 3 }, { name: "GA", people: 1 }, { name: "", people: 1 }] : [],
    money: { received: receivedFor(event), typed: p.income, more: false },
  };
}

function guestOf(p: Plan, s: { id?: string; personId?: string; name?: string }): Guest {
  const had = p.guests.find((g) => (s.id ? g.id === s.id : s.personId ? g.personId === s.personId : false));
  if (had) return had;
  if (s.id) throw new PlanStop("not_found");
  if (s.personId && !p.added.includes(s.personId)) p.added.push(s.personId);
  const g = guest(s.personId ?? null, s.name ?? null, null, null);
  p.guests.push(g);
  return g;
}
function put(l: ({ id?: unknown } & Record<string, unknown>)[], kind: string, id: string | undefined, row: Record<string, unknown>): void {
  if (!id) return void l.push({ id: newId(kind), ...row });
  const had = l.find((x) => x.id === id);
  if (!had) throw new PlanStop("not_found");
  Object.assign(had, row);
}
export function samplePlanSave(event: string, s: PlanSave): unknown {
  const p = planOf(event);
  if (!p.large && ["notes", "role", "shown", "table", "card"].includes(s.what)) throw new PlanStop("not_large");
  return change(p, s, event), samplePlan(event);
}
/** event = null: a large event's own row. */
function change(p: Plan, s: PlanSave, event: string | null): void {
  if (s.what === "notes") p.notes = s.notes;
  else if (s.what === "shown") p.shown = s.shown;
  else if (s.what === "table") {
    if (s.id && s.seats !== null && p.guests.filter((g) => g.tableId === s.id).length > s.seats) throw new PlanStop("table_full");
    put(p.tables as never, "a6T", s.id, { name: s.name, seats: s.seats });
  } else if (s.what === "role") put(p.roles, "a6R", s.id, { kind: s.kind, job: s.job, name: s.name, phone: s.phone, note: s.note });
  else if (s.what === "cost") put(p.costs, "a6C", s.id, { category: s.category, what: s.item, vendor: s.vendor, amount: s.amount, on: s.on, by: "Sample Staff" });
  else if (s.what === "income") put(p.income, "a6I", s.id, { what: s.item, amount: s.amount, on: s.on });
  else if (s.what === "seat") {
    const t = p.tables.find((x) => x.id === s.tableId), others = p.guests.filter((g) => t && g.tableId === t.id && !(s.id ? g.id === s.id : s.personId && g.personId === s.personId));
    if (s.tableId && !t) throw new PlanStop("not_found");
    if (s.seat !== null && t?.seats && s.seat > t.seats) throw new PlanStop("bad_seat");
    if (s.seat !== null && others.some((g) => g.seat === s.seat)) throw new PlanStop("seat_taken");
    if (t?.seats && others.length >= t.seats) throw new PlanStop("table_full");
    Object.assign(guestOf(p, s), { tableId: s.tableId, seat: s.seat });
  } else if (s.what === "card") {
    const g = guestOf(p, s);
    if (!g.personId) throw new PlanStop("no_card");
    if (s.told && g.sharing === "Keep private" && g.answeredIn === "App") throw new PlanStop("they_said_no");
    const changed = g.headline !== s.headline || g.bio !== s.bio;
    Object.assign(g, { headline: s.headline, bio: s.bio });
    if (s.told) Object.assign(g, { sharing: "Share", answeredOn: sampleDay(0), answeredIn: "Told staff" });
    else if (g.sharing === "Share" && (changed || g.answeredIn === "Told staff")) Object.assign(g, { sharing: "Not answered", answeredOn: null, answeredIn: null });
  } else {
    const e = SAMPLE_EVENTS.find((x) => x.id === event)!;
    if (e.kind === "volunteer") throw new PlanStop("use_checkin");
    if (Math.abs(e.days) > 1) throw new PlanStop("not_open");
    const g = p.guests.find((x) => x.id === s.id), who = s.personId ?? g?.personId;
    if (g) g.here = s.here;
    if (who) { if (s.here) p.came.add(who); else p.came.delete(who); }
  }
}
export const samplePlanRemove = (event: string, what: PlanPart, id: string): unknown => (drop(planOf(event), what, id), samplePlan(event));
function drop(p: Plan, what: PlanPart, id: string): void {
  const l: { id?: unknown }[] = { table: p.tables, role: p.roles, cost: p.costs, income: p.income, guest: p.guests, file: p.files }[what], i = l.findIndex((x) => x.id === id);
  if (i < 0) throw new PlanStop("not_found");
  l.splice(i, 1);
  if (what === "table") for (const g of p.guests) if (g.tableId === id) Object.assign(g, { tableId: null, seat: null });
}
export function sampleFileAdd(event: string, cost: string | null, name: string, type: PlanFileType, bytes: Uint8Array): unknown {
  attach(planOf(event), cost, name, type, bytes);
  return samplePlan(event);
}
function attach(p: Plan, cost: string | null, name: string, type: PlanFileType, bytes: Uint8Array): void {
  if (cost && !p.costs.some((c) => c.id === cost)) throw new PlanStop("not_found");
  p.files.push({ id: newId("069"), on: cost, name, type, bytes });
}
export const sampleFile = (event: string, id: string): Uint8Array | null => planOf(event).files.find((f) => f.id === id)?.bytes ?? null;

const WITH_PHOTO = ["101", "102", "104", "108"].map(person);
export const samplePhotos = (event: string) => ({ eventId: event, people: WITH_PHOTO });
export const samplePhoto = (_event: string, who: string): Uint8Array | null => (WITH_PHOTO.includes(who) ? SAMPLE_JPEG() : null);

// ── large events ─────────────────────────────────────────────────────────────

interface Large { head: LargeDetails; plan: Plan }
const larges = new Map<string, Large>();
const dayOf = (event: string) => sampleDay(SAMPLE_EVENTS.find((e) => e.id === event)!.days);
/** Every large event there is now. The first ask makes the sample weekend, and one from last year. */
function largeMap(): Map<string, Large> {
  if (larges.size) return larges;
  const p = none();
  p.notes = "Friday\n6:00 PM  Welcome reception, hotel terrace\n\nSaturday\n2:00 PM  Set up the ballroom\n5:30 PM  Doors, photos at the step-and-repeat\n6:30 PM  Dinner\n8:00 PM  Program and thank-yous\n\nSunday\n9:00 AM  Farewell breakfast\n11:00 AM  Pack up";
  p.roles = [
    { id: "a6RSAMPLE000001", kind: "In charge", job: "The whole weekend", name: "Sample Coordinator", phone: "(555) 010-0101", note: null },
    { id: "a6RSAMPLE000004", kind: "Contact", job: "Hotel events manager", name: "Morgan Sample", phone: "(555) 010-0144", note: "Ask about the side entrance" },
    { id: "a6RSAMPLE000005", kind: "Emergency", job: "Nearest hospital", name: "Sample General Hospital", phone: "(555) 010-0190", note: "10 minutes away, open all night" },
    { id: "a6RSAMPLE000008", kind: "Emergency", job: "Hotel security", name: null, phone: "(555) 010-0177", note: "Front desk, day and night" },
  ];
  p.costs = [{ id: "a6CSAMPLE000050", category: "Travel and lodging", what: "Rooms for the band and speaker", vendor: "Sample Harbor Hotel", amount: 1140, on: sampleDay(-10), by: "Sample Coordinator" }, { id: "a6CSAMPLE000051", category: "Printing and signs", what: "Weekend programs", vendor: "Sample Print Shop", amount: 285.6, on: sampleDay(-5), by: "Sample Coordinator" }];
  p.files = [{ id: "069SAMPLE000804", on: null, name: "The ballroom", type: "jpg", bytes: SAMPLE_JPEG() }];
  larges.set(WEEKEND, { head: { name: "Sample Gala Weekend", start: dayOf(RECEPTION), end: dayOf(BREAKFAST), place: "Sample Harbor Hotel, Jupiter" }, plan: p });
  larges.set(LAST_YEAR, { head: { name: "Sample Gala Last Year", start: sampleDay(-331), end: sampleDay(-330), place: "Sample Club, Tampa" }, plan: none() });
  return larges;
}
function largeOf(id: string): Large {
  const x = largeMap().get(id);
  if (!x) throw new PlanStop("not_found");
  return x;
}
/** Its days, for the checklist. */
export const sampleLargeHead = (id: string): LargeDetails => largeOf(id).head;
const partsOf = (id: string) => SAMPLE_EVENTS.filter((e) => planOf(e.id).large === id).sort((a, b) => a.days - b.days);
export function sampleLargeList(): unknown {
  return {
    today: sampleDay(0), items: [...largeMap()].map(([id, x]) => ({ id, ...x.head, events: partsOf(id).length })).sort((a, b) => b.start.localeCompare(a.start)),
    inOne: SAMPLE_EVENTS.flatMap((e) => { const l = planOf(e.id).large; return l ? [{ eventId: e.id, largeId: l }] : []; }),
  };
}
const TIMES: Record<string, [string, string]> = { [RECEPTION]: ["6 to 8 PM", "Hotel terrace"], [GALA]: ["6 to 10 PM", "Ballroom"], [BREAKFAST]: ["9 to 11 AM", "Garden room"] };
export function sampleLarge(id: string): unknown {
  const x = largeOf(id), parts = partsOf(id), all = [{ eventId: null as string | null, p: x.plan }, ...parts.map((e) => ({ eventId: e.id as string | null, p: planOf(e.id) }))];
  const rows = (of: (p: Plan) => object[]) => all.flatMap(({ eventId, p }) => of(p).map((r) => ({ ...r, eventId })));
  return {
    today: sampleDay(0), large: { id, ...x.head }, notes: x.plan.notes, categories: CATEGORIES,
    events: parts.map((e) => {
      const p = planOf(e.id), { counts } = samplePlan(e.id);
      return { event: sampleEv(e), time: TIMES[e.id]?.[0] ?? null, place: TIMES[e.id]?.[1] ?? null, signedUp: counts.signedUp, came: counts.came, tables: p.tables.length, seated: p.guests.filter((g) => g.tableId).length, shown: p.shown };
    }),
    roles: rows((p) => p.roles), costs: rows((p) => p.costs.map((c) => ({ ...c, files: filesOn(p, c.id) }))), pictures: rows((p) => filesOn(p, null)),
    money: { events: parts.map((e) => ({ eventId: e.id, received: receivedFor(e.id) })), typed: rows((p) => p.income), more: false },
  };
}
export function sampleLargeAdd(head: LargeDetails): unknown {
  const id = newId("a6P");
  largeMap().set(id, { head, plan: none() });
  return sampleLarge(id);
}
export function sampleLargeSave(id: string, s: LargeSave): unknown {
  const x = largeOf(id);
  if (s.what === "large") x.head = { name: s.name, start: s.start, end: s.end, place: s.place };
  else if (s.what === "event") {
    const p = planOf(s.eventId);
    if (s.add ? p.large && p.large !== id : p.large !== id) throw new PlanStop(s.add ? "in_another" : "not_found");
    p.large = s.add ? id : null;
    if (!s.add) p.shown = false;
  } else change(x.plan, s, null);
  return sampleLarge(id);
}
export const sampleLargeRemove = (id: string, what: PlanPart, row: string): unknown => (drop(largeOf(id).plan, what, row), sampleLarge(id));
export function sampleLargeDrop(id: string): unknown {
  const { plan: p } = largeOf(id);
  if (partsOf(id).length || p.costs.length || p.income.length || p.files.length || sampleChecked(id)) throw new PlanStop("not_empty");
  larges.delete(id);
  return sampleLargeList();
}
export const sampleLargeFileAdd = (id: string, f: { cost: string | null; name: string; type: PlanFileType; bytes: Uint8Array }): unknown => (attach(largeOf(id).plan, f.cost, f.name, f.type, f.bytes), sampleLarge(id));
export const sampleLargeFile = (id: string, f: string): Uint8Array | null => largeOf(id).plan.files.find((x) => x.id === f)?.bytes ?? null;

// ── the member side of the gala dinner ───────────────────────────────────────

const cards = new Map<string, MyCard>();
export function sampleTables(contactId: string): unknown {
  const c = cards.get(contactId), t = planOf(GALA);
  if (!t.shown) return { contactId, tables: [] };
  const people = t.guests.filter((g) => g.tableId === "a6TSAMPLE000001" && g.personId && g.sharing === "Share")
    .map((g) => { const [first, last] = nameOf(g.personId!).split(" "); return { name: `${first} ${last[0]}.`, headline: g.headline, bio: g.bio, photo: WITH_PHOTO.includes(g.personId!) ? "069SAMPLE000001AAA" : null }; });
  return { contactId, tables: [{ event: GALA, name: "Sample Gala Dinner", start: dayOf(GALA), time: "6 to 10 PM", place: "Sample Harbor Hotel, Jupiter", table: "Table 1", seat: 5,
    headline: c?.headline ?? null, bio: c?.bio ?? null, sharing: !c ? "asked" : c.share ? "share" : "private", people }] };
}
export function sampleCard(contactId: string, event: string, card: MyCard): unknown {
  if (event !== GALA) throw new PlanStop("not_found");
  cards.set(contactId, card);
  return { contactId, table: (sampleTables(contactId) as { tables: unknown[] }).tables[0] };
}
