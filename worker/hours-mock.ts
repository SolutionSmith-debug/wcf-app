// Made-up volunteer hours for local sample-data mode. Behaves like WCF_MemberHours and WCF_AppHours closely enough to
// click through: hours sent on the volunteer's page or link wait on the staff page, and approving them puts them in the
// hours log and on the certificate. Kept until the dev server restarts. Nobody here is real.

import { mockName, mockOutsideHours, mockPersonHours, mockSignHours } from "./events-mock";
import { isSampleSupporter } from "./member-me";
import { sampleDay } from "./member-events";
import { VOLUNTEER_TERMS } from "../src/lib/member-events";
import { WAITING_MAX, type WorkEntry } from "../src/lib/volunteer-hours";

type Entry = WorkEntry & { id: string; contactId: string; sentOn: string; state: "waiting" | "declined" };
let entries: Entry[] = [], seq = 0;
const agreed = new Set<string>();

export function resetHoursMock(): void {
  seq = 0;
  agreed.clear();
  const e = (contactId: string, day: number, hours: number, kind: WorkEntry["kind"], place: WorkEntry["place"], details: string): Entry =>
    ({ id: newId(), contactId, day: sampleDay(day), hours, kind, place, details, sentOn: sampleDay(day + 1), state: "waiting" });
  entries = [
    e("003SAMPLE0000103", -6, 4, "Marketing and social media", "Home or online", "Wrote and scheduled the sample food pantry posts"),
    e("003SAMPLE0000105", -4, 2.5, "Technology and websites", "My workplace", "Fixed the sample sign-up spreadsheet"),
    e("003SAMPLE0000104", -2, 6, "Dog training and care", "WCF office or training site", "Kennel cleaning and leash walks with sample dogs"),
  ];
}
const newId = () => `a1HSAMPLE${String(++seq + 500).padStart(6, "0")}`;
resetHoursMock();

const nameOf = (contactId: string) => mockName(contactId) ?? (isSampleSupporter(contactId) ? "Riley Sample" : "Jordan Sample");
const same = (a: WorkEntry, b: WorkEntry) => a.day === b.day && a.hours === b.hours && a.kind === b.kind && a.details === b.details;
/** The two sample events the Volunteer page shows everyone but the supporter, then the hours staff approved. */
function approvedOf(contactId: string): Record<string, unknown>[] {
  const known = mockName(contactId) !== null && !/^003SAMPLE000000/.test(contactId);
  const events = known || isSampleSupporter(contactId) ? [] : [{ day: sampleDay(-40), hours: 3, event: "Sample Food Pantry" }, { day: sampleDay(-96), hours: 2.5, event: "Sample Beach Clean-Up" }];
  return [...mockPersonHours(contactId), ...events];
}

export function mockMyHours(contactId: string): Record<string, unknown> {
  const name = nameOf(contactId), mine = entries.filter((e) => e.contactId === contactId);
  return {
    contactId, name, firstName: name.split(" ")[0], agreedVersion: agreed.has(contactId) ? VOLUNTEER_TERMS.version : null,
    waiting: mine.filter((e) => e.state === "waiting"), declined: mine.filter((e) => e.state === "declined"), approved: approvedOf(contactId), more: false,
  };
}
export function mockSendHours(contactId: string, e: WorkEntry, agree: boolean): Record<string, unknown> | string {
  const mine = entries.filter((x) => x.contactId === contactId && x.state === "waiting");
  if (agree) agreed.add(contactId);
  if (!agreed.has(contactId)) return "agree_first";
  if (mine.some((x) => same(x, e))) return "duplicate";
  if (mine.length >= WAITING_MAX) return "too_many";
  entries.push({ ...e, id: newId(), contactId, sentOn: sampleDay(0), state: "waiting" });
  return mockMyHours(contactId);
}
export function mockUndoHours(contactId: string, id: string): Record<string, unknown> | string {
  const n = entries.length;
  entries = entries.filter((e) => !(e.id === id && e.contactId === contactId && e.state === "waiting"));
  return entries.length === n ? "gone" : mockMyHours(contactId);
}

/** signer: the name to sign with, or null as on a track's shared sign-in. */
export function mockWaiting(signer: string | null): Record<string, unknown> {
  return {
    signer,
    waiting: entries.filter((e) => e.state === "waiting").sort((a, b) => a.sentOn.localeCompare(b.sentOn))
      .map((e) => ({ ...e, personId: e.contactId, name: nameOf(e.contactId), own: false })),
    more: false,
  };
}
/** The person decided about, or a reason it couldn't be done. */
export function mockDecide(id: string, as: WorkEntry | null, signature = ""): { personId: string } | string {
  const e = entries.find((x) => x.id === id && x.state === "waiting");
  if (!e) return "not_waiting";
  if (as) {
    entries = entries.filter((x) => x !== e);
    mockOutsideHours(e.contactId, as, "Logged", signature);
  } else e.state = "declined";
  return { personId: e.contactId };
}
export function mockAddWork(contactId: string, e: WorkEntry, signature: string): { personId: string } | string {
  if (!mockName(contactId)) return "not_found";
  mockOutsideHours(contactId, e, "Entered", signature);
  return { personId: contactId };
}
export const mockSignFor = (contactId: string, signature: string): void => mockSignHours(contactId, signature);
/** The sample volunteer who opted out of email. */
const ASKED = "003SAMPLE0000106";
export function mockHoursPerson(contactId: string): Record<string, unknown> | null {
  const name = mockName(contactId);
  return name ? { personId: contactId, name, noMail: contactId === ASKED ? "asked" : null, email: contactId === ASKED ? null : `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.org`, approved: approvedOf(contactId), more: false } : null;
}
