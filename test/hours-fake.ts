// WCF_MemberHours as Salesforce answers it, plus things it should never send, to prove the app drops them.
import { CONTACT_A, CONTACT_B, json } from "./member-helpers";
import { VOLUNTEER_TERMS } from "../src/lib/member-events";
import { todayEt } from "../worker/member-data";

export const HOURS_PATH = "/services/apexrest/wcfmemberhours/v1/";
export const WAIT_A = "a1HWK0000000WAITAA", WAIT_B = "a1HWK0000000WAITBB";
export const ENTRY = { day: todayEt(), hours: 2.5, kind: "Marketing and social media", place: "Home or online", details: "Wrote posts" };

interface Row { id: string; day: string; hours: number; kind: string; place: string; details: string }
interface Person { name: string; agreed: string | null; waiting: Row[]; approved: unknown[]; declined: Row[] }
/** What Salesforce holds, and how the next answers go wrong. */
export const hf: { people: Record<string, Person>; answerFor: string | null; more: boolean; sent: Record<string, unknown>[] } = { people: {}, answerFor: null, more: false, sent: [] };
export function resetHours(): void {
  const waiting = (id: string, details: string) => [{ id, ...ENTRY, details, reviewer: "Pat Staff" }];
  hf.people = {
    [CONTACT_A]: { name: "Ann Example", agreed: null, waiting: waiting(WAIT_A, "ANN'S WORK"), declined: [{ id: WAIT_A, ...ENTRY, details: "Not this one" }],
      approved: [
        { day: "2026-11-02", hours: 3, event: "Pantry Day", kind: null, place: null, details: "LEAK", email: "leak@example.org" },
        { day: "2025-05-02", hours: 4.25, event: "LEAK campaign", kind: "Office and admin work", place: "My workplace", details: "Filed papers", reviewedBy: "Pat Staff", signedBy: "Robin Sample", signedOn: "2026-12-24" },
        { day: "2026-10-01", hours: 0, event: "No hours" },
      ] },
    [CONTACT_B]: { name: "Bea Other", agreed: VOLUNTEER_TERMS.version, waiting: waiting(WAIT_B, "BEA'S WORK"), declined: [], approved: [] },
  };
  hf.answerFor = null;
  hf.more = false;
  hf.sent = [];
}
const answer = (id: string) => {
  const p = hf.people[id];
  return json({ contactId: hf.answerFor ?? id, name: p.name, firstName: p.name.split(" ")[0], agreedVersion: p.agreed, waiting: p.waiting, approved: p.approved, declined: p.declined, more: hf.more, note: "staff leak" });
};
export function hoursFake(u: URL, init?: RequestInit): Response {
  const step = u.pathname.slice(HOURS_PATH.length);
  if ((init?.method ?? "GET") === "GET") {
    const id = u.searchParams.get("contact") ?? "";
    return step === "mine" && hf.people[id] ? answer(id) : json({ error: "not_found" }, 404);
  }
  const b = JSON.parse(String(init?.body)) as Record<string, unknown>, id = String(b.contact), p = hf.people[id];
  hf.sent.push(b);
  if (!p) return json({ error: "not_found" }, 404);
  if (step === "undo") {
    if (!p.waiting.some((w) => w.id === b.id)) return json({ error: "gone" }, 409);
    p.waiting = p.waiting.filter((w) => w.id !== b.id);
    return answer(id);
  }
  if (b.wording) p.agreed = String(b.terms);
  if (p.agreed !== b.terms) return json({ error: "agree_first" }, 409);
  p.waiting.push({ id: "a1HWK0000000NEW1AA", day: String(b.day), hours: Number(b.hours), kind: String(b.kind), place: String(b.place), details: String(b.details) });
  return answer(id);
}
