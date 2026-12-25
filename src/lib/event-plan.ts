// Planning one WCF event: tables and seats, who is in charge of what, who to call, costs with their receipts, and how it
// went. Shared by the Worker (worker/event-plan.ts, worker/member-table.ts) and the pages. No browser or Worker globals.

import type { SignupState, TrackedEvent } from "./event-signups";

export const PLAN_MAX = { notes: 4000, table: 80, seats: 100, name: 80, job: 80, phone: 40, note: 255, item: 120, vendor: 80, amount: 1_000_000, headline: 80, bio: 600, fileName: 120, title: 80, place: 120 } as const;
export const ROLE_KINDS = ["In charge", "Contact", "Emergency"] as const;
export type RoleKind = (typeof ROLE_KINDS)[number];
/** What someone said about showing their card to the others at their table. */
export const SHARING = ["Not answered", "Share", "Keep private"] as const;
export type Sharing = (typeof SHARING)[number];
export const PLAN_FILE_TYPES = ["pdf", "jpg", "png", "heic"] as const;
export type PlanFileType = (typeof PLAN_FILE_TYPES)[number];

export interface PlanFile { id: string; name: string; type: PlanFileType }
export interface PlanTable { id: string; name: string; seats: number | null }
/** personId null = a guest WCF has only a name for. answeredIn: "App" when they said it themselves, "Told staff" when staff recorded it. */
export interface PlanGuest {
  id: string; personId: string | null; name: string; tableId: string | null; seat: number | null; state: SignupState;
  headline: string | null; bio: string | null; sharing: Sharing; sharePhoto: boolean; answeredOn: string | null; answeredIn: "App" | "Told staff" | null;
}
export interface PlanPerson { personId: string; name: string; state: SignupState }
export interface PlanRole { id: string; kind: RoleKind; job: string; name: string | null; phone: string | null; note: string | null }
export interface PlanCost { id: string; category: string; what: string; vendor: string | null; amount: number; on: string | null; by: string | null; files: PlanFile[] }
export interface PlanIncome { id: string; what: string; amount: number; on: string | null }
/** received = payments in Salesforce saved against this event, by kind. typed = totals staff added by hand. */
export interface PlanMoney { received: Record<MoneyKind, number>; typed: PlanIncome[]; more: boolean }
export const MONEY_KINDS = ["event", "gift", "part", "grant", "unsure"] as const;
export type MoneyKind = (typeof MONEY_KINDS)[number];
export interface Counted { name: string; people: number }

/**
 * GET /api/event-plan/:id, and the answer to every change. large = the large event it is part of: only then does it have a
 * plan and tables. money is null for staff who don't see Finances.
 */
export interface EventPlan {
  today: string; event: TrackedEvent; large: { id: string; name: string } | null; notes: string | null; shown: boolean;
  tables: PlanTable[]; guests: PlanGuest[]; people: PlanPerson[]; roles: PlanRole[]; costs: PlanCost[]; pictures: PlanFile[]; categories: string[];
  counts: { signedUp: number; came: number; noShow: number; canceled: number; hours: number };
  heard: Counted[]; states: Counted[]; money: PlanMoney | null;
}

/** One change. what says which part; the rest are that part's own fields. */
export type PlanSave =
  | { what: "notes"; notes: string | null }
  | { what: "shown"; shown: boolean }
  | { what: "table"; id?: string; name: string; seats: number | null }
  | { what: "role"; id?: string; kind: RoleKind; job: string; name: string | null; phone: string | null; note: string | null }
  | { what: "cost"; id?: string; category: string; item: string; vendor: string | null; amount: number; on: string }
  | { what: "income"; id?: string; item: string; amount: number; on: string }
  | ({ what: "seat"; tableId: string | null; seat: number | null } & GuestKey)
  | ({ what: "card"; headline: string | null; bio: string | null; told: boolean; photo: boolean } & GuestKey)
  | ({ what: "here"; here: boolean } & GuestKey);
/** A guest: by their place on the plan, by their record, or a new name. */
export interface GuestKey { id?: string; personId?: string; name?: string }
export const PLAN_PARTS = ["table", "role", "cost", "income", "guest", "file"] as const;
export type PlanPart = (typeof PLAN_PARTS)[number];

// ── a large event: a weekend of several events, planned together ─────────────

export interface LargeHead { id: string; name: string; start: string; end: string; place: string | null }
/** GET /api/large-events. inOne = which events are already in one. */
export interface LargeList { today: string; items: (LargeHead & { events: number })[]; inOne: { eventId: string; largeId: string }[] }
/** One event in it. seated = guests with a table. shown = guests can see their own table. */
export interface LargePart { event: TrackedEvent; time: string | null; place: string | null; signedUp: number; came: number; tables: number; seated: number; shown: boolean }
/** Whose row it is: one of the events in it, or null for the whole of it. */
export interface Belongs { eventId: string | null }
export interface LargeEvent {
  today: string; large: LargeHead; notes: string | null; events: LargePart[]; categories: string[];
  roles: (PlanRole & Belongs)[]; costs: (PlanCost & Belongs)[]; pictures: (PlanFile & Belongs)[];
  money: { events: { eventId: string; received: PlanMoney["received"] }[]; typed: (PlanIncome & Belongs)[]; more: boolean } | null;
}
export interface LargeDetails { name: string; start: string; end: string; place: string | null }
/** A change to the large event itself. A row that belongs to one of its events is changed on that event (PlanSave). */
export type LargeSave = ({ what: "large" } & LargeDetails) | { what: "event"; eventId: string; add: boolean } | Extract<PlanSave, { what: "notes" | "role" | "cost" | "income" }>;
export const LARGE_PARTS = ["large", "role", "cost", "income", "file"] as const;
export type LargeRemove = (typeof LARGE_PARTS)[number];

// ── a guest's own table (member side) ────────────────────────────────────────

/** Someone at their table who chose to share: first name and last initial, and a ref to their photo if they share that too. */
export interface TableMate { name: string; headline: string | null; bio: string | null; photo: string | null }
export interface MyTable {
  ref: string; name: string; start: string | null; time: string | null; place: string | null; table: string; seat: number | null;
  headline: string | null; bio: string | null; sharing: "asked" | "share" | "private"; sharePhoto: boolean; people: TableMate[];
}
export interface MyCard { headline: string; bio: string; share: boolean; photo: boolean }

// ── adding it up ─────────────────────────────────────────────────────────────

const cents = (n: number) => Math.round(n * 100);
const sum = (l: { amount: number }[]) => l.reduce((a, x) => a + cents(x.amount), 0) / 100;
export const costTotal = (p: Pick<EventPlan, "costs">): number => sum(p.costs);

/**
 * The cost a form just added, for its receipt: the one that wasn't on the page before. Someone else may have added a
 * cost to the same event since this page was read, so among several new ones it is the one that says what was typed,
 * the latest when two say the same. Null when none does: a receipt never goes on someone else's cost.
 * typed is what the Add a cost form sent: its item, amount and on (the day) are what tell one cost from another.
 */
export function addedCost<T extends PlanCost>(before: readonly { id: string }[], now: readonly T[], typed: Record<string, unknown>): T | null {
  const had = new Set(before.map((c) => c.id)), fresh = now.filter((c) => !had.has(c.id));
  if (fresh.length <= 1) return fresh[0] ?? null;
  const amount = typeof typed.amount === "number" && Number.isFinite(typed.amount) ? cents(typed.amount) : null;
  const same = fresh.filter((c) => cents(c.amount) === amount && c.on === typed.on);
  const item = typeof typed.item === "string" ? typed.item.trim() : "", named = same.filter((c) => c.what === item);
  return (named.length ? named : same).at(-1) ?? null;
}

export const eventOver = (p: Pick<EventPlan, "event" | "today">): boolean => (p.event.end ?? p.event.start) < p.today;
export interface Bottom { cost: number; payments: number; typed: number; unsorted: number; came: number; left: number; costEach: number | null; paidEach: number | null; people: number; byCame: boolean }
/**
 * What it cost beside what came in. Payments nobody has sorted yet stay out of the total. Per person: by who came once the
 * event is over and has people marked as there, by who signed up until then.
 */
export function bottomLine(p: EventPlan): Bottom | null {
  if (!p.money) return null;
  const r = p.money.received, payments = (cents(r.event) + cents(r.gift) + cents(r.part) + cents(r.grant)) / 100, typed = sum(p.money.typed), cost = costTotal(p);
  const came = (cents(payments) + cents(typed)) / 100, byCame = eventOver(p) && p.counts.came > 0, people = byCame ? p.counts.came : p.counts.signedUp, each = (n: number) => (people ? cents(n / people) / 100 : null);
  return { cost, payments, typed, unsorted: r.unsure, came, left: (cents(came) - cents(cost)) / 100, costEach: each(cost), paidEach: each(came), people, byCame };
}

/** What came in, by kind, for the page. */
export const moneyKinds = (r: PlanMoney["received"], typed: number): [string, number][] =>
  [["Tickets and entry", r.event], ["Gifts", r.gift], ["Gift part of a ticket", r.part], ["Grants", r.grant], ["Added by staff", typed]];

const sorted = (r: PlanMoney["received"]): number => cents(r.event) + cents(r.gift) + cents(r.part) + cents(r.grant);
/** The same for a large event: all of it. No figure per person, because one guest can come to several of its events. */
export function largeBottom(d: LargeEvent): Bottom | null {
  if (!d.money) return null;
  const all = d.money.events.map((x) => x.received), typed = sum(d.money.typed), cost = costTotal(d), came = (all.reduce((a, r) => a + sorted(r), 0) + cents(typed)) / 100;
  return { cost, payments: (cents(came) - cents(typed)) / 100, typed, unsorted: all.reduce((a, r) => a + cents(r.unsure), 0) / 100, came, left: (cents(came) - cents(cost)) / 100, costEach: null, paidEach: null, people: 0, byCame: false };
}
export const receivedAll = (d: LargeEvent): PlanMoney["received"] =>
  Object.fromEntries(MONEY_KINDS.map((k) => [k, (d.money?.events ?? []).reduce((a, x) => a + cents(x.received[k]), 0) / 100])) as PlanMoney["received"];
/** One line for each event in it, and one for what is for all of it. came is null for staff who don't see Finances. */
export function largeSplit(d: LargeEvent): { eventId: string | null; name: string; cost: number; came: number | null }[] {
  return [...d.events.map((x) => ({ eventId: x.event.id as string | null, name: x.event.name })), { eventId: null, name: "Shared by all of them" }].map((x) => {
    const mine = <T extends Belongs>(l: T[]) => l.filter((r) => r.eventId === x.eventId), got = d.money?.events.find((e) => e.eventId === x.eventId);
    return { ...x, cost: sum(mine(d.costs)), came: d.money ? ((got ? sorted(got.received) : 0) + cents(sum(mine(d.money.typed)))) / 100 : null };
  });
}

/**
 * People at one table, in seat order, those without a seat number last. Someone who canceled still shows at a table
 * they hold: Salesforce keeps their seat (nobody else can be given it) until staff move them off. With no table
 * they hold nothing and aren't listed.
 */
export const atTable = (p: Pick<EventPlan, "guests">, tableId: string | null): PlanGuest[] =>
  p.guests.filter((g) => g.tableId === tableId && (g.state !== "canceled" || tableId !== null)).sort((a, b) => (a.seat ?? 999) - (b.seat ?? 999) || a.name.localeCompare(b.name));
