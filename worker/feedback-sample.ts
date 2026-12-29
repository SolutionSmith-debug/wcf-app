// Made-up feedback for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with (WCF_AppFeedback and
// WCF_MemberFeedback). One list for both sides, so what the sample member sends shows on the staff page. Nobody here is real.

import type { FeedbackKind, FeedbackState } from "../src/lib/feedback";
import { mustBeFor } from "./member-data";
import { SalesforceError } from "./salesforce";

interface Row { id: string; kind: FeedbackKind; about: string | null; text: string; state: FeedbackState; device: string | null; on: string; contact: string | null; person: string | null; by: string | null; changedOn: string | null; changedBy: string | null }
export interface SampleSend { kind: FeedbackKind; about: string | null; text: string; device: string | null }

const ME = "Sample Staff", DAY = 86_400_000;
const NAMES: Record<string, string> = { "003SAMPLE0000001": "Jordan Reyes", "003SAMPLE0000005": "Tom Okafor" };
let rows: Row[] | null = null, made = 9600;
const nextId = () => `a0XSAMPLE${String(++made).padStart(7, "0")}`;
const watched = (s: string): boolean => /sample watch phrase/i.test(s);

function build(): Row[] {
  const ago = (d: number) => new Date(Date.now() - d * DAY).toISOString();
  const row = (kind: FeedbackKind, state: FeedbackState, days: number, about: string | null, text: string, more: Partial<Row>): Row =>
    ({ id: nextId(), kind, state, about, text, device: null, on: ago(days), contact: null, person: null, by: null, changedOn: null, changedBy: null, ...more });
  const from = (contact: string): Partial<Row> => ({ contact, person: NAMES[contact] });
  const taken = (days: number, by = "Sample Coordinator"): Partial<Row> => ({ changedOn: ago(days), changedBy: by });
  return [
    row("bug", "new", 1, "Fitness", "I pressed Save on my workout and the page went back to the top. I wasn’t sure if it saved.\n\nIt did, when I looked again.", { ...from("003SAMPLE0000005"), device: "Safari on iPhone" }),
    row("suggestion", "new", 2, "Events", "Could events show how long the drive is? I’d go to more of them.", from("003SAMPLE0000001")),
    row("bug", "working", 4, "Volunteers", "The list jumps when I open someone from the bottom of it.", { by: ME, device: "Chrome on Windows", ...taken(3) }),
    row("feedback", "new", 6, null, "The bigger text is a real help. Thank you.", from("003SAMPLE0000005")),
    row("suggestion", "closed", 20, "My class", "Put the time zone next to the class time.", { ...from("003SAMPLE0000001"), ...taken(15) }),
    row("feedback", "closed", 31, "Summaries", "I like having the week on one page. The print is a little small.", { by: ME, ...taken(28) }),
  ];
}
const store = (): Row[] => (rows ??= build());
const newest = (a: Row, b: Row) => b.on.localeCompare(a.on);
const sent = (r: Row) => ({ id: r.id, kind: r.kind, about: r.about, text: r.text, state: r.state, on: r.on });
const item = (r: Row) => ({ ...sent(r), device: r.device, member: r.by === null, personId: r.contact, person: r.person, by: r.by, changedOn: r.changedOn, changedBy: r.changedBy });

export const sampleStaffMine = () => ({ admin: true, mine: store().filter((r) => r.by === ME).sort(newest).map(sent), more: 0 });
export function sampleStaffSend(f: SampleSend) {
  store().push({ ...f, id: nextId(), state: "new", on: new Date().toISOString(), contact: null, person: null, by: ME, changedOn: null, changedBy: null });
  const now = sampleStaffMine();
  return { ...now, id: now.mine[0].id };
}
export const sampleAll = (show: string) => ({ show, items: store().filter((r) => (r.state === "closed") === (show === "closed")).sort(newest).map(item), more: 0 });
export function sampleMove(id: string, was: FeedbackState, state: FeedbackState) {
  const r = store().find((x) => x.id === id);
  if (!r) throw new SalesforceError("not_found", "no sample feedback");
  if (r.state !== was) throw new SalesforceError("upstream", "sample 409", "changed");
  Object.assign(r, { state, changedOn: new Date().toISOString(), changedBy: ME });
  return { item: item(r) };
}

export const sampleMemberMine = (contact: string) => mustBeFor({ contactId: contact, mine: store().filter((r) => r.contact === contact).sort(newest).map(sent), more: 0 }, contact);
export function sampleMemberSend(contact: string, f: SampleSend) {
  const id = nextId();
  store().push({ ...f, id, state: "new", on: new Date().toISOString(), contact, person: NAMES[contact] ?? "Sample Member", by: null, changedOn: null, changedBy: null });
  return { ...sampleMemberMine(contact), id, support: watched(f.text) };
}

/** What waits on an admin (worker/todo.ts), as WCF_AppFeedback.waiting answers: a count, never a record. */
export function sampleFeedbackWaiting() {
  const open = store().filter((r) => r.state === "new").sort(newest);
  return open.length ? [{ n: open.length, bugs: open.filter((r) => r.kind === "bug").length, since: open.at(-1)!.on.slice(0, 10) }] : [];
}
