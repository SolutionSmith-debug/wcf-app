// Built-in SAMPLE data for local development only (DEV_MOCK=1 on localhost).
// Every person here is fictional. Nothing in this file is ever served from a real host.

import { SAMPLE_JPEG } from "./photo-data";
import { SalesforceError } from "./salesforce";
import { phoneDigits } from "../src/lib/phone-digits";
import { mayTake, type TrackKey } from "../src/lib/tracks";
import type { Trying } from "../src/lib/trying";
import type {
  HomeData, IntakeData, K9Data, OutreachStatus, PersonData, ResiliencyData, SearchData, SearchRow, StaffData, SumDogApp, SumDogCheckin,
  SummaryData, SummaryDays, SummaryProgram, SumOutreach, SumPerson, SystemsData, Track, WorkData, WorkFilter, WorkItem,
} from "./types";

const DAY = 86_400_000;
const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ymd = (daysAgo: number) => iso(daysAgo).slice(0, 10);

interface MockOutreach {
  id: string; ref: string; reason: string; track: Track; status: string;
  /** null = a website or partner inquiry (a Salesforce Lead): no person page. */
  personId: string | null; personName: string; openedDaysAgo: number; phone?: string; email?: string; details?: string;
  lastUpdateDaysAgo: number | null; lastUpdateBy: string | null; log: string[];
  assignedToId?: string | null; followUpOn?: string | null;
  /** In the "Couldn't reach them" group (WCF_OutreachRetry). */
  trying?: Trying | null;
  /** What they wrote with "Ask WCF to call me". */
  memberNote?: string | null;
}

/** The rule as it ships: 2 days apart, 5 at most. The sample has them switched on. */
const trying = (sinceDays: number, sent: number, more: Partial<Trying> = {}): Trying => ({
  state: "emailing", why: null, since: iso(sinceDays), sent, most: 5, days: 2, on: true, lastOn: sent > 0 ? ymd(1) : null, nextOn: ymd(-1), ...more,
});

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
  // Second records for three of the people above (worker/merge-mock.ts).
  "003SAMPLE0000031": { name: "Thomas Okafor", email: "thomas.okafor@example.com", phone: "(555) 010-5567", city: "Nashville", state: "TN" },
  "003SAMPLE0000032": { name: "Jordan Reyes", email: "j.reyes@example.com", phone: "(555) 010-2231", city: "Clarksville", state: "TN" },
  "003SAMPLE0000034": { name: "Marc Bell", email: "mbell@example.com", phone: "", city: "Killeen", state: "TX" },
};

/** Who may be invited, as WCF_AppInvites says it. Dana asked not to be contacted, and the VFW post is no participant. */
export function mockInvitees(ids: string[]): { people: unknown[] } {
  return { people: ids.flatMap((id) => {
    const p = PEOPLE[id];
    return p ? [{ id, own: false, name: p.name, email: p.email, stop: id.endsWith("2") ? "do_not_contact" : null, participant: !id.endsWith("6"), sameEmail: Object.values(PEOPLE).filter((o) => o.email === p.email).length }] : [];
  }) };
}
/** Who had every reminder and is to be called. */
export function mockToCall(ids: string[]): { people: unknown[] } {
  return { people: ids.flatMap((id) => (PEOPLE[id] ? [{ id, name: PEOPLE[id].name, phone: PEOPLE[id].phone || null, stop: false }] : [])) };
}

function seed(): MockOutreach[] {
  const s = (d: number) => new Date(Date.now() - d * DAY).toISOString().slice(0, 16).replace("T", " ");
  return [
    { id: "a0XSAMPLE000001", ref: "OUT-00101", reason: "High-Risk Result", track: "resiliency", status: "Pending Outreach", personId: "003SAMPLE0000001", personName: "Jordan Reyes", openedDaysAgo: 2, lastUpdateDaysAgo: null, lastUpdateBy: null, log: [`${s(2)} | System | Opened: High-Risk Result (Baseline check-in flagged)`] },
    { id: "a0XSAMPLE000002", ref: "OUT-00102", reason: "High-Risk Result", track: "resiliency", status: "Contacted", personId: "003SAMPLE0000002", personName: "Dana Whitfield", openedDaysAgo: 6, lastUpdateDaysAgo: 4, lastUpdateBy: "Sample Coordinator", assignedToId: "005SAMPLE000000002", followUpOn: ymd(-2), log: [`${s(4)} | Sample Coordinator | Contacted: Left voicemail, will call Thursday`, `${s(5)} | Sample Coordinator | Claimed`, `${s(6)} | System | Opened: High-Risk Result (3-Month check-in flagged)`] },
    { id: "a0XSAMPLE000003", ref: "OUT-00103", reason: "Service Dog Application", track: "k9", status: "Pending Outreach", personId: "003SAMPLE0000003", personName: "Marcus Bell", openedDaysAgo: 9, lastUpdateDaysAgo: null, lastUpdateBy: null, assignedToId: ME, log: [`${s(8)} | Sample Coordinator | Assigned to Sample Staff`, `${s(9)} | System | Opened: Service Dog Application (Application Submitted)`] },
    { id: "a0XSAMPLE000004", ref: "OUT-00104", reason: "New Interest", track: "resiliency", status: "Pending Outreach", personId: "003SAMPLE0000004", personName: "Alicia Moreno", openedDaysAgo: 1, lastUpdateDaysAgo: null, lastUpdateBy: null, log: [`${s(1)} | System | Opened: New Interest`] },
    { id: "a0XSAMPLE000005", ref: "OUT-00105", reason: "New Interest", track: "resiliency", status: "Pending Outreach", personId: "003SAMPLE0000005", personName: "Tom Okafor", openedDaysAgo: 5, lastUpdateDaysAgo: null, lastUpdateBy: null, log: [`${s(5)} | System | Opened: New Interest (Added automatically from Service Dog Application)`] },
    { id: "a0XSAMPLE000006", ref: "OUT-00106", reason: "Partnership Inquiry", track: "community", status: "Pending Outreach", personId: "003SAMPLE0000006", personName: "Riverside VFW Post", details: "Corporate Partnership form; Organization: Riverside VFW Post; Prefers email | Message: Our post would like to hear about sponsoring a table this spring.", openedDaysAgo: 3, lastUpdateDaysAgo: null, lastUpdateBy: null, log: [`${s(3)} | System | Opened: Partnership Inquiry`] },
    { id: "a0XSAMPLE000007", ref: "OUT-00107", reason: "Service Dog Application", track: "k9", status: "Pending Outreach", personId: "003SAMPLE0000005", personName: "Tom Okafor", openedDaysAgo: 5, lastUpdateDaysAgo: null, lastUpdateBy: null, log: [`${s(5)} | System | Opened: Service Dog Application (Fee Paid)`] },
    { id: "a0XSAMPLE000008", ref: "OUT-00108", reason: "Website Inquiry", track: "community", status: "Pending Outreach", personId: null, personName: "Priya Nandan", phone: "(555) 010-3348", email: "priya.n@example.com", details: "Contact Us form. Prefers email. Message: How can my office volunteer at the next pack-out?", openedDaysAgo: 0, lastUpdateDaysAgo: null, lastUpdateBy: null, log: [`${s(0)} | System | Opened: Website Inquiry`] },
    { id: "a0XSAMPLE000010", ref: "OUT-00110", reason: "Call Request", track: "resiliency", status: "Pending Outreach", personId: "003SAMPLE0000002", personName: "Dana Whitfield", openedDaysAgo: 0, lastUpdateDaysAgo: null, lastUpdateBy: null, log: [`${s(0)} | Member, in the WCF app | Asked for a call. About: A check-in. Best time: Afternoon (Eastern). Left a note`],
      memberNote: "I have a question about the next check-in.\nAfter 3 is easiest, I pick up my kids before that." },
    { id: "a0XSAMPLE000009", ref: "OUT-00109", reason: "Volunteer Application", track: "community", status: "Follow-up Complete", personId: "003SAMPLE0000004", personName: "Alicia Moreno", openedDaysAgo: 14, lastUpdateDaysAgo: 12, lastUpdateBy: "Sample Coordinator", log: [`${s(12)} | Sample Coordinator | Follow-up Complete`, `${s(14)} | System | Opened: Volunteer Application`] },
    { id: "a0XSAMPLE000011", ref: "OUT-00111", reason: "High-Risk Result", track: "resiliency", status: "Unable to Reach", personId: "003SAMPLE0000003", personName: "Marcus Bell", openedDaysAgo: 6, lastUpdateDaysAgo: 4, lastUpdateBy: "Sample Coordinator", trying: trying(4, 2), log: [`${s(1)} | WCF, automatic | Automatic email 2 of 5 sent`, `${s(3)} | WCF, automatic | Automatic email 1 of 5 sent`, `${s(4)} | Sample Coordinator | Unable to Reach: Called twice, no answer`, `${s(6)} | System | Opened: High-Risk Result`] },
    { id: "a0XSAMPLE000012", ref: "OUT-00112", reason: "Volunteer Application", track: "community", status: "Unable to Reach", personId: null, personName: "Robin Lindqvist", phone: "(555) 010-6120", email: "r.lindqvist@example.com", openedDaysAgo: 16, lastUpdateDaysAgo: 12, lastUpdateBy: "Sample Coordinator", trying: trying(12, 5, { state: "decide", why: "max", lastOn: ymd(3), nextOn: null }), log: [`${s(1)} | WCF, automatic | Automatic emails ended: no answer to the last one`, `${s(12)} | Sample Coordinator | Unable to Reach`, `${s(16)} | System | Opened: Volunteer Application`] },
    { id: "a0XSAMPLE000013", ref: "OUT-00113", reason: "New Interest", track: "resiliency", status: "Unable to Reach", personId: "003SAMPLE0000001", personName: "Jordan Reyes", openedDaysAgo: 12, lastUpdateDaysAgo: 0, lastUpdateBy: "Sample Staff", trying: trying(0, 0), log: [`${s(0)} | Sample Staff | Unable to Reach: Voicemail is full`, `${s(12)} | System | Opened: New Interest`] },
  ];
}

let store: MockOutreach[] = seed();
/** Test hook: restore the sample set. */
let addedPeople: string[] = [];
/** Someone added on the Volunteers page, until the sample data starts over. */
export function mockNewPerson(id: string, p: { name: string; email: string; phone: string }): void {
  PEOPLE[id] = { ...p, city: "", state: "" };
  addedPeople.push(id);
}
export const mockSame = (name: string, email: string | null, phone: string | null): { id: string; name: string; by: "email" | "phone" | "name" }[] =>
  Object.entries(PEOPLE).flatMap(([id, p]) => {
    const by = email && p.email.toLowerCase() === email ? "email" as const : phone && p.phone.replace(/\D/g, "") === phone ? "phone" as const : p.name.toLowerCase() === name.toLowerCase() ? "name" as const : null;
    return by ? [{ id, name: p.name, by }] : [];
  });

export function resetMock(): void {
  for (const id of addedPeople) delete PEOPLE[id];
  addedPeople = [];
  held.clear();
  store = seed();
  sampleStages.clear();
}

const OPEN = (o: MockOutreach) => !!o.trying || o.status === "Pending Outreach" || (o.reason === "High-Risk Result" && o.status === "Contacted");

function priority(o: MockOutreach): 1 | 2 | 3 {
  if (o.reason === "High-Risk Result") return 1;
  if (o.reason === "Service Dog Application" || o.reason === "New Interest" || o.reason === "Call Request") return 2;
  return 3;
}

function overdue(o: MockOutreach): boolean {
  if (o.followUpOn) return OPEN(o) && o.followUpOn < todayEt(); // a set date replaces the age rule
  if (o.status !== "Pending Outreach") return false;
  return o.openedDaysAgo > (o.reason === "High-Risk Result" ? 1 : 2);
}

function nextAction(o: MockOutreach): string {
  if (o.trying) return o.trying.state === "decide" ? "Decide what to do next" : "Try calling again";
  if (o.reason === "High-Risk Result") return o.status === "Contacted" ? "Finish the follow-up call" : "Call today";
  if (o.reason === "Service Dog Application") return "Call the applicant about next steps";
  if (o.reason === "New Interest") return "Welcome call and intake reminder";
  if (o.reason === "Call Request") return o.memberNote ? "Call them back: read their note first" : "Call them back: they asked in the app";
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
    phone: o.phone ?? PEOPLE[o.personId ?? ""]?.phone ?? null, email: o.email ?? PEOPLE[o.personId ?? ""]?.email ?? null,
    trying: o.trying ?? null, withVolunteer: withVolunteer.of(o.id),
  };
}

function sorted(items: WorkItem[]): WorkItem[] {
  return items.sort((a, b) => a.priority - b.priority || Number(b.overdue) - Number(a.overdue) || b.ageDays - a.ageDays);
}

/** The sample app as someone on a track sees it (DEV_MOCK_TRACK): their own follow-ups, and no flagged ones. */
const onTrack = (track: TrackKey | null) => (o: { reason: string }) => mayTake(track, o.reason);

export function mockWork(filter: WorkFilter, track: TrackKey | null = null): WorkData {
  const open = store.filter(OPEN).filter(onTrack(track)).map(toItem);
  const pick: Record<WorkFilter, (i: WorkItem) => boolean> = {
    all: () => true,
    mine: (i) => i.mine,
    unassigned: (i) => i.assignedToId === null,
    overdue: (i) => i.overdue,
    risk: (i) => i.reason === "High-Risk Result",
    interest: (i) => i.reason === "New Interest",
    calls: (i) => i.reason === "Call Request",
    k9: (i) => i.track === "k9",
    community: (i) => i.track === "community",
    unreached: (i) => i.trying !== null,
  };
  return { asOf: new Date().toISOString(), items: sorted(open.filter(pick[filter])), more: 0 };
}

export function mockHome(track: TrackKey | null = null): HomeData {
  const open = store.filter(OPEN).filter(onTrack(track)).map(toItem);
  const c = (f: (i: WorkItem) => boolean) => open.filter(f).length;
  return {
    asOf: new Date().toISOString(),
    tiles: [
      { key: "mine", label: "Assigned to me", count: c((i) => i.mine), hint: "Open follow-ups you have claimed or been given", filter: "mine" },
      { key: "risk", label: "High-risk follow-ups", count: c((i) => i.reason === "High-Risk Result"), hint: "Open high-risk outreach: not yet contacted, not reached, or contacted and not closed", filter: "risk" },
      { key: "overdue", label: "Overdue", count: c((i) => i.overdue), hint: "Past its follow-up date, or not contacted yet: high-risk after 1 day, everything else after 2 days", filter: "overdue" },
      { key: "unreached", label: "Couldn't reach", count: c((i) => i.trying !== null), hint: "Staff tried and couldn't reach them. They stay here until someone does", filter: "unreached" },
      { key: "calls", label: "Asked for a call", count: c((i) => i.reason === "Call Request"), hint: "Members who pressed \"Ask WCF to call me\" in the app", filter: "calls" },
      { key: "interest", label: "New Resiliency interest", count: c((i) => i.reason === "New Interest"), hint: "Interest forms waiting for a first contact", filter: "interest" },
      { key: "k9", label: "Service dog applicants waiting", count: c((i) => i.track === "k9"), hint: "Applications waiting for outreach", filter: "k9" },
      { key: "community", label: "Inquiries and volunteers", count: c((i) => i.track === "community"), hint: "Website, partner and volunteer inquiries waiting for follow-up", filter: "community" },
    ].filter((t) => !track || ["mine", "overdue", "unreached"].includes(t.key) || (t.key === "calls" || t.key === "interest" ? "resiliency" : t.key) === track),
    work: sorted(open).slice(0, 10),
    // Sample roles: the sample staff member is the deputy and the score viewer, so every panel can be tried.
    safety: track ? { lead: null, deputy: null, flags: false, scores: false } : { lead: "Sample Coordinator", deputy: "Sample Staff", flags: true, scores: true },
  };
}

/** Sample people with a profile photo, so the page is seen with one and without. */
const PHOTOS = new Set(["003SAMPLE0000001", "003SAMPLE0000004"]);
export const mockPersonPhoto = (id: string): Uint8Array | null => (PHOTOS.has(id) ? SAMPLE_JPEG() : null);

export function mockPerson(id: string, track: TrackKey | null = null): PersonData {
  const p = PEOPLE[id];
  if (!p) throw new SalesforceError("not_found", "not found");
  const mine = store.filter((o) => o.personId === id).filter(onTrack(track));
  const hasDog = mine.some((o) => o.track === "k9");
  // A donor: nothing on file in a program.
  const none = id === "003SAMPLE0000031" || addedPeople.includes(id);
  // The same days and steps as participants-sample.ts, so the Participants list and a person's page agree.
  const form = { "1": 12, "3": 21, "4": 1, "5": 5 }[id.slice(-1)] ?? 110;
  const inClass = id.endsWith("2"), intake = inClass ? 100 : id.endsWith("1") ? 2 : id.endsWith("3") ? 15 : null;
  const tracks: PersonData["tracks"] = [
    {
      key: "resiliency", label: "Resiliency Program",
      current: none ? "Not started" : inClass ? "In a cohort" : id.endsWith("1") ? "Awaiting Cohort" : id.endsWith("3") ? "Assessed" : "Intake Invited",
      steps: [
        { label: "Interest form received", done: !none, date: none ? null : ymd(form), note: "" },
        { label: "Invited to intake", done: !none, date: none ? null : ymd(form), note: "" },
        { label: "Intake check-in completed", done: !none && intake !== null, date: none || intake === null ? null : ymd(intake), note: "" },
        { label: "Placed in a cohort", done: inClass, date: null, note: inClass ? "Cohort 3" : "" },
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
    person: { id, name: p.name, email: p.email, phone: p.phone, city: p.city, state: p.state, photo: PHOTOS.has(id) },
    tracks: id === "003SAMPLE0000006" ? [] : tracks.filter((t) => !track || t.key === track),
    outreach: mine.map((o) => ({
      id: o.id, ref: o.ref, reason: o.reason, status: o.status, openedOn: iso(o.openedDaysAgo),
      lastUpdateOn: o.lastUpdateDaysAgo === null ? null : iso(o.lastUpdateDaysAgo), lastUpdateBy: o.lastUpdateBy,
      log: o.log, open: OPEN(o), trying: o.trying ?? null, withVolunteer: withVolunteer.of(o.id),
      assignedToId: o.assignedToId ?? null, assignedToName: staffName(o.assignedToId), followUpOn: o.followUpOn ?? null,
      memberNote: o.memberNote ?? null,
    })),
    salesforceUrl: "#sample-data",
    canViewScores: track === null,
  };
}

export function mockUpdateOutreach(id: string, status: OutreachStatus, note: string): WorkItem {
  const o = store.find((x) => x.id === id);
  if (!o) throw new SalesforceError("not_found", "not found");
  // As Salesforce does: someone a colleague already reached isn't moved to the couldn't-reach group by an out-of-date page.
  if (status === "Unable to Reach" && !OPEN(o)) throw new SalesforceError("upstream", "salesforce 409", "closed");
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  if (status !== "Unable to Reach") o.trying = null;
  else o.trying ??= o.personId !== null && held.has(o.personId) ? { ...trying(0, 0), state: "stopped", why: "staff", nextOn: null } : trying(0, 0);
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

/** Which outreach volunteer has an inquiry, by name. outreach-sample.ts fills it in: this file is read early, so it must not need that one. */
export const withVolunteer: { of: (outreach: string) => string | null } = { of: () => null };

/** An inquiry as an outreach volunteer may see it (worker/outreach-sample.ts). program = WCF has that person in one, so it stays with staff. */
export function mockInquiry(id: string) {
  const o = store.find((x) => x.id === id);
  if (!o) return null;
  const i = toItem(o);
  return { reason: o.reason, open: OPEN(o), personId: o.personId, name: o.personName, phone: i.phone, email: i.email, message: o.details ?? null, on: ymd(o.openedDaysAgo), program: o.personId !== null && o.personId !== "003SAMPLE0000006" };
}
/** What a volunteer did with it goes in its history. The status stays as it is. */
export function mockInquiryNote(id: string, who: string, what: string): void {
  const o = store.find((x) => x.id === id);
  if (!o) return;
  o.log.unshift(`${new Date().toISOString().slice(0, 16).replace("T", " ")} | ${who} | ${what}`);
  Object.assign(o, { lastUpdateDaysAgo: 0, lastUpdateBy: who });
}

/** Who a follow-up is about and how to reach them (WCF_AppReach's "ways"). One sample person asked for no email. */
export function mockReach(id: string): Record<string, unknown> {
  const o = store.find((x) => x.id === id);
  if (!o) throw new SalesforceError("not_found", "not found");
  const i = toItem(o);
  return {
    id, personId: i.personId, firstName: i.personName.split(" ")[0], phone: i.phone, email: i.email, stop: null, doNotCall: false,
    emailStop: i.personId === "003SAMPLE0000003" ? "email_opt_out" : null, sensitive: i.track !== "community",
  };
}
/** A try is logged and nothing else changes: the follow-up stays open. */
export function mockTried(id: string, what: string): WorkItem {
  const o = store.find((x) => x.id === id);
  if (!o) throw new SalesforceError("not_found", "not found");
  if (!OPEN(o)) throw new SalesforceError("upstream", "salesforce 409", "closed");
  logLine(o, what);
  o.lastUpdateDaysAgo = 0;
  o.lastUpdateBy = "Sample Staff";
  return toItem(o);
}

/** People whose automatic emails staff stopped: it holds until someone starts them again. */
const held = new Set<string>();
/** Stops the automatic emails to someone in the group, or starts them again from the first. */
export function mockEmails(id: string, what: "stop" | "start"): WorkItem {
  const o = store.find((x) => x.id === id);
  if (!o) throw new SalesforceError("not_found", "not found");
  if (!o.trying) throw new SalesforceError("upstream", "salesforce 409", "closed");
  // Stop and Start are for the person, so for every follow-up of theirs in the group.
  if (o.personId) what === "stop" ? held.add(o.personId) : held.delete(o.personId);
  for (const x of store) if (x === o || (o.personId !== null && x.personId === o.personId && x.trying && x.trying.state === (what === "stop" ? "emailing" : "stopped")))
    x.trying = what === "stop" ? { ...x.trying!, state: "stopped", why: "staff", nextOn: null } : trying(0, 0);
  logLine(o, what === "stop" ? "Stopped the automatic emails" : "Started the automatic emails again");
  return toItem(o);
}

export function mockStaff(): StaffData {
  return {
    staff: STAFF.map((x) => ({
      id: x.id, name: x.name, me: x.id === ME,
      responder: x.id !== "005SAMPLE000000003",
      role: x.id === "005SAMPLE000000002" ? "lead" as const : x.id === ME ? "deputy" as const : null,
      track: x.id === "005SAMPLE000000003" ? "k9" as const : null,
    })),
  };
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

// ── section pages (sample data) ──────────────────────────────────────────────


const row = (personId: string, status: string, daysAgo: number, extra: Record<string, unknown> = {}) => ({
  personId, name: PEOPLE[personId]?.name ?? "Unknown person", status, date: ymd(daysAgo), days: daysAgo, ...extra,
});

export function mockIntake(): IntakeData {
  const block = <T,>(rows: T[]) => ({ available: true, count: rows.length, rows });
  return {
    asOf: new Date().toISOString(), recentDays: 14,
    newInterest: block([row("003SAMPLE0000004", "Intake Invited", 1), row("003SAMPLE0000005", "Intake Invited", 5)]),
    invited: block([
      row("003SAMPLE0000005", "Intake Invited", 5, { possibleDuplicate: true }),
      row("003SAMPLE0000004", "Intake Invited", 1, { possibleDuplicate: false }),
    ]),
    awaitingCohort: block([row("003SAMPLE0000001", "Awaiting Cohort", 12)]),
    newIntake: block([row("003SAMPLE0000001", "Intake completed", 2)]),
  };
}

/** The same order and rules as WCF_AppViews.search. */
export function mockSearch(q: string): SearchData {
  const t = q.trim().replace(/\s+/g, " ").toLowerCase(), digits = phoneDigits(t);
  const words = t.split(/[^\p{L}\p{N}]+/u).filter(Boolean), number = /^[0-9 ()+./-]+$/.test(t);
  /** Every word typed starts a part of it. */
  const holds = (x: string) => { const parts = x.toLowerCase().split(/[^\p{L}\p{N}]+/u); return words.length > 0 && words.every((w) => parts.some((p) => p.startsWith(w))); };
  const last = (n: string) => n.slice(n.indexOf(" ") + 1);
  const rank = (p: (typeof PEOPLE)[string]): [number, SearchRow["by"]] | null => {
    const phone = p.phone.replace(/\D/g, "");
    if (number) return digits.length >= 2 && [0, 3, 6].some((i) => phone.startsWith(digits, i)) ? [4, "phone"] : null;
    if (p.name.toLowerCase().startsWith(t)) return [1, "name"];
    if (last(p.name).toLowerCase().startsWith(t)) return [2, "name"];
    if (t.length < 2) return null;
    return holds(p.name) ? [3, "name"] : holds(p.email) ? [5, "email"] : null;
  };
  return {
    asOf: new Date().toISOString(), query: q.trim(),
    people: Object.entries(PEOPLE)
      .flatMap(([id, p]) => { const r = rank(p); return r ? [{ id, p, at: r[0], by: r[1] }] : []; })
      .sort((a, b) => a.at - b.at || (a.at === 1 ? a.p.name.localeCompare(b.p.name) : last(a.p.name).localeCompare(last(b.p.name)) || a.p.name.localeCompare(b.p.name)))
      .slice(0, 25)
      .map(({ id, p, by }) => ({ id, name: p.name, email: p.email, place: `${p.city}, ${p.state}`, status: null, by, phone: by === "phone" ? p.phone : null })),
  };
}

export function mockResiliency(track: TrackKey | null = null): ResiliencyData {
  const risk = (o: MockOutreach) => ({ outreachId: o.id, ref: o.ref, personId: o.personId, name: o.personName, status: o.status, openedOn: iso(o.openedDaysAgo), owner: staffName(o.assignedToId) });
  const openRisk = store.filter((o) => !track && OPEN(o) && o.reason === "High-Risk Result");
  return {
    asOf: new Date().toISOString(), available: true, rosters: true, zoomTests: true, checkins: true, riskAvailable: !track, ratingsAvailable: true,
    cohorts: [
      {
        id: "a0YSAMPLE000004", name: "Cohort 4 (January)", status: "Planned", type: "Veteran", start: ymd(-25), end: ymd(-75), capacity: 15, finished: false,
        enrolled: 1, lapsed: 0, closedRisk: 0, people: [{ personId: "003SAMPLE0000001", name: "Jordan Reyes", status: "Enrolled", zoomTestedOn: sampleZoom.get("003SAMPLE0000001") ?? null }], checkins: [],
        risk: openRisk.filter((o) => o.personId === "003SAMPLE0000001").map(risk),
        ratings: [{ week: 1, average: 4.6, count: 9 }, { week: 2, average: 4.2, count: 8 }, { week: 3, average: 3.9, count: 7 }],
      },
      {
        id: "a0YSAMPLE000005", name: "Cohort 5 (sample, in progress)", status: "Active", type: "Veteran", start: ymd(16), end: ymd(-26), capacity: 15, finished: false,
        enrolled: 4, lapsed: 0, closedRisk: 0,
        people: [
          { personId: "003SAMPLE0000002", name: "Dana Whitfield", status: "Active", zoomTestedOn: ymd(18) }, { personId: "003SAMPLE0000003", name: "Marcus Bell", status: "Active", zoomTestedOn: null },
          { personId: "003SAMPLE0000005", name: "Tom Okafor", status: "Active", zoomTestedOn: null }, { personId: "003SAMPLE0000001", name: "Jordan Reyes", status: "Active", zoomTestedOn: null },
        ],
        checkins: [], risk: [], ratings: [{ week: 1, average: 4.4, count: 4 }],
      },
      {
        id: "a0YSAMPLE000003", name: "Cohort 3", status: "Completed", type: "Veteran", start: ymd(120), end: ymd(70), capacity: 15, finished: true,
        enrolled: 1, lapsed: 1, closedRisk: 0, people: [{ personId: "003SAMPLE0000002", name: "Dana Whitfield", status: "Completed", zoomTestedOn: null }],
        checkins: [
          { personId: "003SAMPLE0000002", name: "Dana Whitfield", wave: "60-Day", status: "Lapsed", due: ymd(8), overdue: true },
          { personId: "003SAMPLE0000002", name: "Dana Whitfield", wave: "3-Month", status: "Invited", due: ymd(-6), overdue: false },
        ],
        risk: openRisk.filter((o) => o.personId === "003SAMPLE0000002").map(risk),
        ratings: [],
      },
    ],
    riskNoCohort: [],
  };
}

/** Sample stage moves made from the Service Dog board (kept while the dev server runs). */
const sampleStages = new Map<string, string>();
const SAMPLE_DOG_APPS: K9Data["open"] = [
  { id: "a0ZSAMPLE000001", ref: "PROG-00101", personId: "003SAMPLE0000003", name: "Marcus Bell", stage: "Application Submitted", submittedOn: ymd(9), daysWaiting: 9, feePaid: false, feeWaived: true, outreachStatus: "Pending Outreach", owner: "Sample Staff", references: { total: 3, tried: 2, confirmed: 1, concern: 0 } },
  { id: "a0ZSAMPLE000002", ref: "PROG-00102", personId: "003SAMPLE0000005", name: "Tom Okafor", stage: "Fee Paid", submittedOn: ymd(5), daysWaiting: 5, feePaid: true, feeWaived: false, outreachStatus: "Pending Outreach", owner: null, references: { total: 3, tried: 0, confirmed: 0, concern: 0 } },
  { id: "a0ZSAMPLE000003", ref: "PROG-00103", personId: "003SAMPLE0000004", name: "Alicia Moreno", stage: "Registration Started", submittedOn: null, daysWaiting: null, feePaid: false, feeWaived: false, outreachStatus: null, owner: null, references: { total: 0, tried: 0, confirmed: 0, concern: 0 } },
];
const SAMPLE_STAGE_ORDER = ["Registration Started", "Application Submitted", "Fee Paid", "Interview", "Board Review", "Approved/Placed", "Declined"];

/** Every sample application, whatever its stage. */
export const sampleDogApps = (): K9Data["open"] => SAMPLE_DOG_APPS.map((a) => ({ ...a, stage: sampleStages.get(a.id) ?? a.stage }));
/** One sample application, approved ones too. */
export const mockDogApp = (id: string): K9Data["open"][number] | undefined => sampleDogApps().find((a) => a.id === id);
export function mockK9(): K9Data {
  const closed = (stage: string) => stage === "Approved/Placed" || stage === "Declined", open = sampleDogApps();
  return {
    asOf: new Date().toISOString(), available: true, outreachAvailable: true, total: open.length,
    stages: SAMPLE_STAGE_ORDER.map((stage) => ({ stage, count: open.filter((a) => a.stage === stage).length, closed: closed(stage) })),
    open: open.filter((a) => !closed(a.stage)),
  };
}

/** Move a sample applicant (the same rules as WCF_AppTools.moveStage). */
export function mockMoveStage(id: string, stage: string, from: readonly string[]): K9Data | "not_found" | "bad_state" {
  const a = mockDogApp(id);
  if (!a) return "not_found";
  if (!from.includes(a.stage)) return "bad_state";
  sampleStages.set(id, stage);
  return mockK9();
}

// ── summaries (sample data) ──────────────────────────────────────────────────

const sampleBlock = <T,>(rows: T[]) => ({ available: true, count: rows.length, rows });

function sumPerson(personId: string | null, label: string | null, daysAgo: number | null, extra: Partial<SumPerson> = {}): SumPerson {
  const p = personId ? PEOPLE[personId] : undefined;
  const last = store.filter((o) => o.personId === personId && o.lastUpdateDaysAgo !== null).sort((a, b) => a.lastUpdateDaysAgo! - b.lastUpdateDaysAgo!)[0];
  return {
    personId, name: p?.name ?? "Unknown person", phone: p?.phone ?? null, email: p?.email ?? null, label,
    on: daysAgo === null ? null : ymd(daysAgo), days: daysAgo, possibleDuplicate: false, remindersDone: false,
    outreachStatus: last?.status ?? null, outreachBy: last?.lastUpdateBy ?? null, outreachOn: last ? ymd(last.lastUpdateDaysAgo!) : null, ...extra,
  };
}
function sumOutreach(o: MockOutreach, label: string | null = null): SumOutreach {
  return {
    ...sumPerson(o.personId, label, o.openedDaysAgo), name: o.personName,
    ...(o.phone ? { phone: o.phone } : {}), ...(o.email ? { email: o.email } : {}),
    outreachStatus: o.status, outreachBy: o.lastUpdateBy, outreachOn: o.lastUpdateDaysAgo === null ? null : ymd(o.lastUpdateDaysAgo),
    outreachId: o.id, ref: o.ref, reason: o.reason, owner: staffName(o.assignedToId), overdue: overdue(o), open: OPEN(o),
    details: null, leadUrl: o.personId ? null : "#sample-data", trying: o.trying ?? null,
  };
}

export function mockSummary(program: SummaryProgram, days: SummaryDays): SummaryData {
  const of = (t: Track) => store.filter((o) => o.track === t);
  const t: Track = program === "service-dog" ? "k9" : program;
  const base = {
    asOf: new Date().toISOString(), days, since: ymd(days),
    updated: sampleBlock(of(t).filter((o) => o.lastUpdateDaysAgo !== null && o.lastUpdateDaysAgo <= days).map((o) => sumOutreach(o))),
    earlier: sampleBlock(of(t).filter((o) => o.lastUpdateDaysAgo !== null && o.lastUpdateDaysAgo > days && o.lastUpdateDaysAgo <= 30).map((o) => sumOutreach(o))),
    unreached: sampleBlock(of(t).filter((o) => o.trying).sort((a, b) => priority(a) - priority(b)).map((o) => sumOutreach(o))),
    formErrors: sampleBlock([{ id: "a0WSAMPLE000001", ref: "FERR-00001", receivedOn: iso(1), form: "Sample form", status: "Open" }]),
    orphanFiles: 0,
  };
  if (program === "resiliency") {
    const cohorts = mockResiliency().cohorts;
    const cohortOf = (id: string | null) => cohorts.find((c) => c.people.some((p) => p.personId === id))?.name ?? null;
    const sum = cohorts.map((c) => ({ ...c, people: undefined, risk: undefined, ratings: undefined, openRisk: c.risk.length, checkins: c.checkins.length }));
    return {
      ...base, program,
      risk: sampleBlock(of("resiliency").filter((o) => OPEN(o) && !o.trying && o.reason === "High-Risk Result").map((o) => sumOutreach(o, cohortOf(o.personId)))),
      notContacted: sampleBlock(of("resiliency").filter((o) => o.status === "Pending Outreach" && o.reason === "New Interest").map((o) => sumOutreach(o, "Intake Invited"))),
      newInterest: sampleBlock([["003SAMPLE0000004", 1], ["003SAMPLE0000005", 5]].filter((x) => (x[1] as number) <= days).map((x) => sumPerson(x[0] as string, "Intake Invited", x[1] as number))),
      newIntake: sampleBlock(days === 7 ? [sumPerson("003SAMPLE0000001", "Awaiting Cohort", 2)] : []),
      invited: sampleBlock([
        sumPerson("003SAMPLE0000005", "Intake Invited", 11, { possibleDuplicate: true, remindersDone: true }),
        sumPerson("003SAMPLE0000004", "Intake Invited", 1),
      ]),
      awaiting: sampleBlock([sumPerson("003SAMPLE0000001", "Awaiting Cohort", 12)]),
      current: sampleBlock(sum.filter((c) => !c.finished)), past: sampleBlock(sum.filter((c) => c.finished)),
      checkins: sampleBlock(cohorts.flatMap((c) => c.checkins.map((k) => ({ ...k, cohort: c.name })))),
      changes: sampleBlock(days === 7 ? [{ id: "a0VSAMPLE000001", personId: "003SAMPLE0000003", name: "Marcus Bell", change: "Removed", on: ymd(4), by: "Sample Coordinator" }] : []),
      newlyLapsed: days === 7 ? 1 : 0,
    };
  }
  if (program === "service-dog") {
    const apps: SumDogApp[] = mockK9().open.map((a) => {
      const last = sumPerson(a.personId, null, null);
      return {
        id: a.id, ref: a.ref, personId: a.personId, name: a.name, stage: a.stage, submittedOn: a.submittedOn, days: a.daysWaiting,
        fee: a.feeWaived ? "Waived" : a.feePaid ? "Paid" : "Not recorded", flags: a.id.endsWith("2") ? 1 : 0,
        resiliency: "Interest form only", resiliencyDone: a.id.endsWith("1"), cohort: null,
        outreachStatus: a.outreachStatus, outreachBy: last.outreachBy, outreachOn: last.outreachOn,
      };
    });
    const ck = (id: string, dog: string, personId: string, checkIn: string, daysAgo: number, reminders = 0, flagged = false): SumDogCheckin => ({
      id, dog, personId, name: PEOPLE[personId].name, phone: PEOPLE[personId].phone, email: PEOPLE[personId].email, checkIn, on: ymd(daysAgo), reminders, flagged,
    });
    return {
      ...base, program,
      newApps: sampleBlock(apps.filter((a) => a.days !== null && a.days <= days)),
      waiting: sampleBlock(of("k9").filter((o) => o.status === "Pending Outreach").map((o) => sumOutreach(o))),
      open: sampleBlock(apps), stages: mockK9().stages,
      dogDone: sampleBlock([ck("a0USAMPLE000001", "Sample Rex", "003SAMPLE0000002", "Month 1", 1, 0, true)]),
      dogWaiting: sampleBlock([ck("a0USAMPLE000002", "Sample Belle", "003SAMPLE0000001", "1-Week", 3, 2)]),
      dogOverdue: sampleBlock([ck("a0USAMPLE000003", "Sample Duke", "003SAMPLE0000004", "Month 2", 4, 7)]),
      dogNotSent: sampleBlock<SumDogCheckin>([]),
      dogUpcoming: sampleBlock([ck("a0USAMPLE000004", "Sample Rex", "003SAMPLE0000002", "Month 2", -5)]),
      dogReminderMax: 7,
    };
  }
  const community = of("community");
  return {
    ...base, program,
    received: sampleBlock(community.filter((o) => o.openedDaysAgo <= days).map((o) => sumOutreach(o))),
    waiting: sampleBlock(community.filter((o) => o.status === "Pending Outreach").map((o) => ({ ...sumOutreach(o), details: o.details ?? null }))),
    signups: sampleBlock([{ id: "00vSAMPLE000001", event: "Sample Pantry Day", personId: "003SAMPLE0000004", name: "Alicia Moreno", phone: "(555) 010-9034", email: "alicia.moreno@example.com", status: "Confirmed", on: ymd(1) }]),
    events: sampleBlock([
      { id: "701SAMPLE000001", name: "Sample Pantry Day", start: ymd(-9), end: ymd(-9), past: false, confirmed: 1, total: 1 },
      { id: "701SAMPLE000002", name: "Sample Trail Cleanup", start: null, end: null, past: false, confirmed: 0, total: 0 },
    ]),
    skills: days === 7 ? {
      available: true, total: 3,
      groups: [
        { name: "Events and Logistics", people: 2, skills: [{ skill: "Event setup", count: 2 }, { skill: "Driving", count: 1 }] },
        { name: "Tech and Operations", people: 1, skills: [{ skill: "Data entry", count: 1 }] },
      ],
    } : null,
  };
}

export function mockSystems(): SystemsData {
  return {
    asOf: new Date().toISOString(), admin: true,
    formErrors: { available: true, count: 1, rows: [{ id: "a0WSAMPLE000001", ref: "FERR-00001", receivedOn: iso(1), form: "Sample form", responseId: "12345", error: "Sample: a required field was empty" }] },
    failedJobs: { available: true, count: 0, rows: [] },
    scheduledJobs: { available: true, count: 2, rows: [
      { name: "Sample daily summary", kind: "Apex", state: "WAITING", next: iso(-1), previous: iso(0) },
      { name: "Sample weekly flow", kind: "Flow", state: "WAITING", next: iso(-6), previous: iso(1) },
    ] },
    appLog: null,
  };
}

/** A sample member who has finished the course (GET /api/member/sample/graduate). */
export const SAMPLE_GRADUATE = "003SAMPLE0000004";
/** Someone who just made an account from an invitation: intake still to do, no class, no dog (GET /api/member/sample/new). Ids ending in 2 are in no class. */
export const SAMPLE_NEW = "003SAMPLE0000042";
/** Someone whose service dog application WCF approved, with no dog yet (GET /api/member/sample/approved). */
export const SAMPLE_APPROVED = "003SAMPLE0000062";
/** A member's own home page. Shaped like WCF_MemberApi /home, before the Worker re-shapes it. */
export function mockMemberHome(contactId: string): Record<string, unknown> {
  const step = (label: string, done: boolean, date: string | null = null) => ({ label, done, date });
  const graduate = contactId === SAMPLE_GRADUATE;
  if (contactId === SAMPLE_NEW) {
    return {
      contactId, firstName: "Lee",
      tracks: [{
        key: "resiliency", stage: "interest", followUps: [], intakeOpen: true,
        steps: [step("Interest form received", true, todayEt()), ...["Intake check-in completed", "Placed in a cohort", "Course completed", "3-month check-in", "6-month check-in"].map((x) => step(x, false))],
      }],
    };
  }
  return {
    contactId,
    firstName: contactId.endsWith("2") ? "Dana" : graduate ? "Alicia" : "Sample",
    tracks: [
      {
        key: "resiliency", stage: contactId.endsWith("2") ? "waiting" : graduate ? "finished" : "class", followUps: [],
        steps: [step("Interest form received", true, "2026-12-01"), step("Intake check-in", true, "2026-12-04"), step("Placed in a cohort", !contactId.endsWith("2"), "2026-12-15"),
          step("Course completed", graduate, graduate ? "2026-12-16" : null), step("3-month check-in", false), step("6-month check-in", false)],
      },
      {
        key: "k9", stage: contactId === SAMPLE_APPROVED ? "decision" : "review",
        steps: [step("Application received", true, "2026-12-10"), step("In review", true), step("Interview", contactId === SAMPLE_APPROVED), step("Decision", contactId === SAMPLE_APPROVED)],
      },
    ],
  };
}

/** Week titles and workbook as Salesforce holds them (WCF_SessionReminderJob, WCF_ParticipantEmail). Public course facts. */
const SAMPLE_WEEKS = [
  "Understanding Resilience and Support", "Gratitude and Strengths", "Values-Based Goals",
  "Reframing Thoughts, Emotions, and Actions", "Mindfulness and Self-Regulation",
  "Physical Resilience and Putting It All Together", "Review and Reflection",
];
export function mockMemberCourse(): Record<string, unknown> {
  return {
    weeks: SAMPLE_WEEKS.map((title, i) => ({ week: i + 1, title })),
    workbookUrl: "https://warriorschoice.org/wp-content/uploads/2026/07/WCF-Resiliency-Program-Participant-Workbook.pdf",
  };
}

// ── the sample member's call request and ratings (local sample data only, kept until the dev server restarts) ──
const sampleCalls = new Map<string, string>();
const samplePhones = new Map<string, string>();
const watched = (s: string): boolean => /sample watch phrase/i.test(s);
const sampleZoom = new Map<string, string>();
/** Like WCF_MemberApi /zoom-tested: the first day counts. null = no class to stamp (the second sample person). */
export function mockZoomTested(contactId: string): Record<string, unknown> | null {
  if (contactId.endsWith("2")) return null;
  if (!sampleZoom.has(contactId)) sampleZoom.set(contactId, todayEt());
  return { contactId, zoomTestedOn: sampleZoom.get(contactId) };
}
const sampleRatings = new Map<string, Map<number, number>>();

/** Like WCF_MemberApi /call. Asking adds a "Call Request" to the sample staff work, so both sides can be tried locally. */
export function mockMemberCall(contactId: string, ask?: { about: string; when: string; note?: string; phone?: string }): Record<string, unknown> {
  let created = false;
  if (ask?.phone) samplePhones.set(contactId, ask.phone);
  if (ask && !sampleCalls.has(contactId)) {
    sampleCalls.set(contactId, todayEt());
    const p = PEOPLE[contactId];
    const at = new Date().toISOString().slice(0, 16).replace("T", " ");
    store.push({ id: `a0XSAMPLE${String(100 + store.length).padStart(6, "0")}`, ref: `OUT-00${200 + store.length}`, reason: "Call Request", track: "resiliency",
      status: "Pending Outreach", personId: contactId, personName: p?.name ?? "Sample Member", openedDaysAgo: 0, lastUpdateDaysAgo: null, lastUpdateBy: null,
      log: [`${at} | Member, in the WCF app | Asked for a call. About: ${ask.about}. Best time: ${ask.when} (Eastern)${ask.note ? ". Left a note" : ""}`], memberNote: ask.note ?? null });
    created = true;
  }
  const ending = samplePhones.get(contactId)?.slice(-4) ?? (contactId.endsWith("2") ? null : "2231");
  return { contactId, waiting: sampleCalls.has(contactId), askedOn: sampleCalls.get(contactId) ?? null, phoneEnding: ending, ...(ask ? { created, support: !!ask.note && watched(ask.note) } : {}) };
}
/** Like WCF_MemberApi /phone. */
export function mockMemberPhone(contactId: string, phone: string): Record<string, unknown> {
  samplePhones.set(contactId, phone);
  return mockMemberCall(contactId);
}
/** Like WCF_MemberApi /rate: one rating per session, tapping again changes it. */
export function mockMemberRate(contactId: string, week: number, rating: number): Record<string, unknown> {
  const mine = sampleRatings.get(contactId) ?? new Map<number, number>();
  mine.set(week, rating);
  sampleRatings.set(contactId, mine);
  return { contactId, week, rating };
}

/** A made-up member's class, shaped like Salesforce's answer. The second sample person isn't in a class yet. */
export function mockMemberClass(contactId: string, today: string): Record<string, unknown> {
  const day = (n: number) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const base = { contactId, course: mockMemberCourse(), ratings: [...(sampleRatings.get(contactId) ?? new Map<number, number>())].map(([week, rating]) => ({ week, rating })) };
  if (contactId.endsWith("2")) return { ...base, cohort: null, checkins: [] };
  // The sample graduate's class ended two weeks ago; the others are in Week 3.
  const graduate = contactId === SAMPLE_GRADUATE, first = graduate ? -56 : -14;
  return {
    ...base,
    cohort: {
      name: graduate ? "Sample Cohort (November)" : "Sample Cohort (January)", status: graduate ? "Completed" : "Active", finished: graduate, startDate: day(first), endDate: day(first + 42),
      startTime: "19:00", minutes: 90,
      sessions: SAMPLE_WEEKS.map((_, i) => ({ week: i + 1, date: day(first + 7 * i) })),
      joinUrl: "https://example.zoom.us/w/0000000000?tk=SAMPLE", zoomName: "Sample P.", zoomEmail: "sample@example.org", team: "Bravo", teamChatUrl: "https://chat.google.com/room/SAMPLE",
      zoomTestedOn: sampleZoom.get(contactId) ?? null,
    },
    checkins: [
      { wave: "Course Completion", due: day(29), state: "later" },
      { wave: "3-Month", due: day(118), state: "later" },
      { wave: "6-Month", due: day(210), state: "later" },
    ],
  };
}

/** Made-up classmates, shaped like Salesforce's answer (first name and last initial only). */
export function mockMemberClassmates(contactId: string): Record<string, unknown> {
  if (contactId.endsWith("2")) return { contactId, classmates: [] };
  const people: [string, string, string][] = [
    ["Alex", "P", "Bravo"], ["Casey", "N", "Bravo"], ["Drew", "H", "Alpha"], ["Jamie", "L", "Alpha"],
    ["Morgan", "T", "Charlie"], ["Riley", "S", "Bravo"], ["Taylor", "K", "Charlie"],
  ];
  // A few have sample photos, so both kinds show (worker/photo-data.ts serves any 069SAMPLE id the same outline).
  return { contactId, classmates: people.map(([first, initial, team], i) => ({ first, initial, team, photo: i % 3 === 0 ? `069SAMPLE00${String(100 + i).padStart(4, "0")}` : null })) };
}

/**
 * Made-up graduates. The sample member's own class is still running, but this sample shows the list
 * (as for someone who finished an earlier class) so the page can be seen and checked.
 */
export function mockMemberGraduates(contactId: string): Record<string, unknown> {
  if (contactId.endsWith("2")) return { contactId, graduate: false, graduates: [] };
  const people: [string, string, string][] = [
    ["Avery", "B", "2026-10"], ["Blake", "C", "2026-10"], ["Cameron", "D", "2026-10"], ["Devon", "F", "2026-10"],
    ["Emerson", "G", "2026-06"], ["Finley", "J", "2026-06"], ["Harper", "M", "2026-06"],
    ["Jordan", "Q", "2026-03"], ["Kendall", "R", "2026-03"], ["Logan", "V", "2026-03"],
  ];
  return { contactId, graduate: true, graduates: people.map(([first, initial, classOf], i) => ({ first, initial, classOf, photo: i % 3 === 1 ? `069SAMPLE00${String(200 + i).padStart(4, "0")}` : null })) };
}

/** Made-up scores for the sample people (Salesforce's answer shape, before cleanScores). Fictional, like all sample data. */
export function mockScores(id: string): Record<string, unknown> {
  const p = PEOPLE[id];
  if (!p) throw new SalesforceError("not_found", "not found");
  const m = (value: number, category: string) => ({ value, category });
  return {
    asOf: new Date().toISOString(),
    person: { id, name: p.name },
    rows: [
      { ref: "AR-9002", wave: "Course Completion", on: ymd(5), measures: {
        pcl5: m(31, "DoesNotMeetCriteria"), who5: m(56, "Moderate Well-Being"), cdrisc: m(31, "Moderate"), ders: m(52, "Moderate difficulty"),
        cope: m(0.4, "Balanced"), mspss: m(5.4, "Moderate Support"), gad7: m(6, "Mild"),
      } },
      { ref: "AR-9001", wave: "Baseline", on: ymd(70), measures: {
        pcl5: m(44, "MeetsPTSDCriteria"), who5: m(36, "Low Well-Being"), cdrisc: m(26, "Low"), ders: m(61, "Moderate difficulty"),
        cope: m(-0.2, "Balanced"), mspss: m(4.6, "Moderate Support"),
      } },
    ],
  };
}
