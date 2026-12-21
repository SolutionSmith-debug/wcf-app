// Built-in SAMPLE data for local development only (DEV_MOCK=1 on localhost).
// Every person here is fictional. Nothing in this file is ever served from a real host.

import { SalesforceError } from "./salesforce";
import type { HomeData, OutreachStatus, PersonData, StaffData, Track, WorkData, WorkFilter, WorkItem } from "./types";

const DAY = 86_400_000;
const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ymd = (daysAgo: number) => iso(daysAgo).slice(0, 10);

interface MockOutreach {
  id: string; ref: string; reason: string; track: Track; status: string;
  personId: string; personName: string; openedDaysAgo: number;
  lastUpdateDaysAgo: number | null; lastUpdateBy: string | null; log: string[];
  assignedToId?: string | null; followUpOn?: string | null;
}

/** Fictional staff. The sample sign-in is "Sample Staff". */
const ME = "005SAMPLE000000001";
const STAFF: { id: string; name: string }[] = [
  { id: "005SAMPLE000000002", name: "Sample Coordinator" },
  { id: ME, name: "Sample Staff" },
  { id: "005SAMPLE000000003", name: "Sample Trainer" },
];
const staffName = (id: string | null | undefined) => STAFF.find((x) => x.id === id)?.name ?? null;
/** Today as YYYY-MM-DD in Eastern time, like the Apex class. */
export function todayEt(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

const PEOPLE: Record<string, { name: string; email: string; phone: string; city: string; state: string }> = {
  "003SAMPLE0000001": { name: "Jordan Reyes", email: "jordan.reyes@example.com", phone: "(555) 010-2231", city: "Clarksville", state: "TN" },
  "003SAMPLE0000002": { name: "Dana Whitfield", email: "dana.w@example.com", phone: "(555) 010-8812", city: "Fayetteville", state: "NC" },
  "003SAMPLE0000003": { name: "Marcus Bell", email: "mbell@example.com", phone: "(555) 010-4410", city: "Killeen", state: "TX" },
  "003SAMPLE0000004": { name: "Alicia Moreno", email: "alicia.moreno@example.com", phone: "(555) 010-9034", city: "Tampa", state: "FL" },
  "003SAMPLE0000005": { name: "Tom Okafor", email: "tokafor@example.com", phone: "(555) 010-5567", city: "Nashville", state: "TN" },
  "003SAMPLE0000006": { name: "Riverside VFW Post", email: "post@example.org", phone: "(555) 010-7700", city: "Murfreesboro", state: "TN" },
};

function seed(): MockOutreach[] {
  const s = (d: number) => new Date(Date.now() - d * DAY).toISOString().slice(0, 16).replace("T", " ");
  return [
    { id: "a0XSAMPLE000001", ref: "OUT-00101", reason: "High-Risk Result", track: "resiliency", status: "Pending Outreach", personId: "003SAMPLE0000001", personName: "Jordan Reyes", openedDaysAgo: 2, lastUpdateDaysAgo: null, lastUpdateBy: null, log: [`${s(2)} | System | Opened: High-Risk Result (Baseline check-in flagged)`] },
    { id: "a0XSAMPLE000002", ref: "OUT-00102", reason: "High-Risk Result", track: "resiliency", status: "Contacted", personId: "003SAMPLE0000002", personName: "Dana Whitfield", openedDaysAgo: 6, lastUpdateDaysAgo: 4, lastUpdateBy: "Sample Coordinator", assignedToId: "005SAMPLE000000002", followUpOn: ymd(-2), log: [`${s(4)} | Sample Coordinator | Contacted: Left voicemail, will call Thursday`, `${s(5)} | Sample Coordinator | Claimed`, `${s(6)} | System | Opened: High-Risk Result (3-Month check-in flagged)`] },
    { id: "a0XSAMPLE000003", ref: "OUT-00103", reason: "Service Dog Application", track: "k9", status: "Pending Outreach", personId: "003SAMPLE0000003", personName: "Marcus Bell", openedDaysAgo: 9, lastUpdateDaysAgo: null, lastUpdateBy: null, assignedToId: ME, log: [`${s(8)} | Sample Coordinator | Assigned to Sample Staff`, `${s(9)} | System | Opened: Service Dog Application (Application Submitted)`] },
    { id: "a0XSAMPLE000004", ref: "OUT-00104", reason: "New Interest", track: "resiliency", status: "Pending Outreach", personId: "003SAMPLE0000004", personName: "Alicia Moreno", openedDaysAgo: 1, lastUpdateDaysAgo: null, lastUpdateBy: null, log: [`${s(1)} | System | Opened: New Interest`] },
    { id: "a0XSAMPLE000005", ref: "OUT-00105", reason: "New Interest", track: "resiliency", status: "Pending Outreach", personId: "003SAMPLE0000005", personName: "Tom Okafor", openedDaysAgo: 5, lastUpdateDaysAgo: null, lastUpdateBy: null, log: [`${s(5)} | System | Opened: New Interest (Added automatically from Service Dog Application)`] },
    { id: "a0XSAMPLE000006", ref: "OUT-00106", reason: "Partnership Inquiry", track: "community", status: "Pending Outreach", personId: "003SAMPLE0000006", personName: "Riverside VFW Post", openedDaysAgo: 3, lastUpdateDaysAgo: null, lastUpdateBy: null, log: [`${s(3)} | System | Opened: Partnership Inquiry`] },
    { id: "a0XSAMPLE000007", ref: "OUT-00107", reason: "Service Dog Application", track: "k9", status: "Pending Outreach", personId: "003SAMPLE0000005", personName: "Tom Okafor", openedDaysAgo: 5, lastUpdateDaysAgo: null, lastUpdateBy: null, log: [`${s(5)} | System | Opened: Service Dog Application (Fee Paid)`] },
  ];
}

let store: MockOutreach[] = seed();
/** Test hook: restore the sample set. */
export function resetMock(): void {
  store = seed();
}

const OPEN = (o: MockOutreach) => o.status === "Pending Outreach" || (o.reason === "High-Risk Result" && o.status === "Contacted");

function priority(o: MockOutreach): 1 | 2 | 3 {
  if (o.reason === "High-Risk Result") return 1;
  if (o.reason === "Service Dog Application" || o.reason === "New Interest") return 2;
  return 3;
}

function overdue(o: MockOutreach): boolean {
  if (o.followUpOn) return OPEN(o) && o.followUpOn < todayEt(); // a set date replaces the age rule
  if (o.status !== "Pending Outreach") return false;
  return o.openedDaysAgo > (o.reason === "High-Risk Result" ? 1 : 2);
}

function nextAction(o: MockOutreach): string {
  if (o.reason === "High-Risk Result") return o.status === "Contacted" ? "Finish the follow-up call" : "Call today";
  if (o.reason === "Service Dog Application") return "Call the applicant about next steps";
  if (o.reason === "New Interest") return "Welcome call and intake reminder";
  return "Reply to the inquiry";
}

function toItem(o: MockOutreach): WorkItem {
  return {
    id: o.id, ref: o.ref, reason: o.reason, track: o.track, status: o.status, priority: priority(o),
    personId: o.personId, personName: o.personName, openedOn: iso(o.openedDaysAgo),
    lastUpdateOn: o.lastUpdateDaysAgo === null ? null : iso(o.lastUpdateDaysAgo), lastUpdateBy: o.lastUpdateBy,
    ageDays: o.openedDaysAgo, overdue: overdue(o), nextAction: nextAction(o),
    assignedToId: o.assignedToId ?? null, assignedToName: staffName(o.assignedToId),
    mine: o.assignedToId === ME, followUpOn: o.followUpOn ?? null,
  };
}

function sorted(items: WorkItem[]): WorkItem[] {
  return items.sort((a, b) => a.priority - b.priority || Number(b.overdue) - Number(a.overdue) || b.ageDays - a.ageDays);
}

export function mockWork(filter: WorkFilter): WorkData {
  const open = store.filter(OPEN).map(toItem);
  const pick: Record<WorkFilter, (i: WorkItem) => boolean> = {
    all: () => true,
    mine: (i) => i.mine,
    unassigned: (i) => i.assignedToId === null,
    overdue: (i) => i.overdue,
    risk: (i) => i.reason === "High-Risk Result",
    interest: (i) => i.reason === "New Interest",
    k9: (i) => i.track === "k9",
    community: (i) => i.track === "community",
  };
  return { asOf: new Date().toISOString(), items: sorted(open.filter(pick[filter])) };
}

export function mockHome(): HomeData {
  const open = store.filter(OPEN).map(toItem);
  const c = (f: (i: WorkItem) => boolean) => open.filter(f).length;
  return {
    asOf: new Date().toISOString(),
    tiles: [
      { key: "mine", label: "Assigned to me", count: c((i) => i.mine), hint: "Open follow-ups you have claimed or been given", filter: "mine" },
      { key: "risk", label: "High-risk follow-ups", count: c((i) => i.reason === "High-Risk Result"), hint: "Open high-risk outreach: not yet contacted, or contacted and not closed", filter: "risk" },
      { key: "overdue", label: "Overdue", count: c((i) => i.overdue), hint: "Past its follow-up date, or not contacted yet: high-risk after 1 day, everything else after 2 days", filter: "overdue" },
      { key: "interest", label: "New Resiliency interest", count: c((i) => i.reason === "New Interest"), hint: "Interest forms waiting for a first contact", filter: "interest" },
      { key: "k9", label: "Service dog applicants waiting", count: c((i) => i.track === "k9"), hint: "Applications waiting for outreach", filter: "k9" },
      { key: "community", label: "Inquiries and volunteers", count: c((i) => i.track === "community"), hint: "Website, partner and volunteer inquiries waiting for follow-up", filter: "community" },
    ],
    work: sorted(open).slice(0, 10),
  };
}

export function mockPerson(id: string): PersonData {
  const p = PEOPLE[id];
  if (!p) throw new SalesforceError("not_found", "not found");
  const mine = store.filter((o) => o.personId === id);
  const hasDog = mine.some((o) => o.track === "k9");
  const tracks: PersonData["tracks"] = [
    {
      key: "resiliency", label: "Resiliency Program", current: id.endsWith("2") ? "In a cohort" : "Interest form only",
      steps: [
        { label: "Interest form received", done: true, date: ymd(20), note: "" },
        { label: "Invited to intake", done: true, date: ymd(20), note: "" },
        { label: "Intake check-in completed", done: id.endsWith("2") || id.endsWith("1"), date: id.endsWith("1") ? ymd(2) : id.endsWith("2") ? ymd(100) : null, note: "" },
        { label: "Placed in a cohort", done: id.endsWith("2"), date: null, note: id.endsWith("2") ? "Cohort 3" : "" },
        { label: "Course completed", done: false, date: null, note: "" },
        { label: "End-of-course check-in", done: false, date: null, note: "" },
        { label: "3-month check-in", done: false, date: null, note: "" },
        { label: "6-month check-in", done: false, date: null, note: "" },
      ],
    },
  ];
  if (hasDog) {
    tracks.unshift({
      key: "k9", label: "Service Dog Program", current: "Application submitted",
      steps: [
        { label: "Application submitted", done: true, date: ymd(9), note: "" },
        { label: "Application fee paid or waived", done: true, date: ymd(9), note: "Waived" },
        { label: "Contacted by WCF staff", done: false, date: null, note: "" },
        { label: "References on file", done: true, date: null, note: "2 on file" },
        { label: "Resiliency program completed", done: false, date: null, note: "Interest form only" },
        { label: "Interview", done: false, date: null, note: "" },
        { label: "Board review", done: false, date: null, note: "" },
        { label: "Approved and placed with a dog", done: false, date: null, note: "" },
      ],
    });
  }
  return {
    asOf: new Date().toISOString(),
    person: { id, name: p.name, email: p.email, phone: p.phone, city: p.city, state: p.state },
    tracks: id === "003SAMPLE0000006" ? [] : tracks,
    outreach: mine.map((o) => ({
      id: o.id, ref: o.ref, reason: o.reason, status: o.status, openedOn: iso(o.openedDaysAgo),
      lastUpdateOn: o.lastUpdateDaysAgo === null ? null : iso(o.lastUpdateDaysAgo), lastUpdateBy: o.lastUpdateBy,
      log: o.log, open: OPEN(o),
      assignedToId: o.assignedToId ?? null, assignedToName: staffName(o.assignedToId), followUpOn: o.followUpOn ?? null,
    })),
    salesforceUrl: "#sample-data",
  };
}

export function mockUpdateOutreach(id: string, status: OutreachStatus, note: string): WorkItem {
  const o = store.find((x) => x.id === id);
  if (!o) throw new SalesforceError("not_found", "not found");
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  o.status = status;
  o.lastUpdateDaysAgo = 0;
  o.lastUpdateBy = "Sample Staff";
  o.log.unshift(`${stamp} | Sample Staff | ${status}${note ? ": " + note : ""}`);
  return toItem(o);
}

function logLine(o: MockOutreach, what: string): void {
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  o.log.unshift(`${stamp} | Sample Staff | ${what}`);
}

export function mockStaff(): StaffData {
  return { staff: STAFF.map((x) => ({ id: x.id, name: x.name, me: x.id === ME })) };
}

export function mockAssign(id: string, userId: string | null): WorkItem {
  const o = store.find((x) => x.id === id);
  if (!o) throw new SalesforceError("not_found", "not found");
  if (userId !== null && !staffName(userId)) throw new SalesforceError("bad_request", "bad user");
  if ((o.assignedToId ?? null) === userId) return toItem(o);
  o.assignedToId = userId;
  logLine(o, userId === null ? "Unassigned" : userId === ME ? "Claimed" : `Assigned to ${staffName(userId)}`);
  return toItem(o);
}

export function mockFollowUp(id: string, date: string | null): WorkItem {
  const o = store.find((x) => x.id === id);
  if (!o) throw new SalesforceError("not_found", "not found");
  if (date !== null && date < todayEt()) throw new SalesforceError("bad_request", "bad date");
  if ((o.followUpOn ?? null) === date) return toItem(o);
  o.followUpOn = date;
  logLine(o, date === null ? "Follow-up date cleared" : `Follow-up set for ${date}`);
  return toItem(o);
}
