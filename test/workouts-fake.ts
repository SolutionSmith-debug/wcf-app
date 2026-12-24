// What WCF_MemberWorkouts in Salesforce would answer, for the app's tests: each member's own workouts, and the copy that goes
// on a post or a message. It adds fields Salesforce must never send, so the tests can prove the app drops them.
import { json } from "./member-helpers";

interface Row { id: string; member: string; title: string; plan: string }
export const wf = {
  rows: [] as Row[],
  lifts: [] as Record<string, unknown>[],
  calls: [] as { route: string; contact: string; body: Record<string, unknown> }[],
  /** Answer as if for this Contact instead: a Salesforce mix-up the app must catch. */
  answerAs: null as string | null,
  /** Refuse the next write with this code (409). */
  refuse: null as string | null,
};
export function resetWorkouts() {
  Object.assign(wf, { rows: [], lifts: [], calls: [], answerAs: null, refuse: null });
}
export function workout(member: string, title: string, plan: string): Row {
  const w = { id: `a6WWK0000BUILT${String(wf.rows.length + 1).padStart(4, "0")}`, member, title, plan };
  wf.rows.push(w);
  return w;
}
/** Null = none asked for; undefined = not theirs. */
export function copyOf(member: string, id: unknown): string | null | undefined {
  if (id === undefined || id === null) return null;
  const w = wf.rows.find((r) => r.id === id && r.member === member);
  return w && `${w.title}\n${w.plan}`;
}

export function workoutsFake(u: URL, init?: RequestInit): Response {
  const get = (init?.method ?? "GET") === "GET", b = get ? {} : (JSON.parse(String(init?.body)) as Record<string, unknown>), contact = get ? u.searchParams.get("contact") ?? "" : String(b.contact);
  const route = u.pathname.split("/v1/")[1]!, contactId = wf.answerAs ?? contact, own = wf.rows.find((r) => r.id === b.workout && r.member === contact);
  const view = (w: Row) => ({ ...w, memberName: "Leak Name", sharedWith: 3 });
  wf.calls.push({ route, contact, body: b });
  if (route === "list") return json({ contactId, workouts: wf.rows.filter((r) => r.member === contact).map(view), lifts: wf.lifts.filter((l) => l.member === contact) });
  if (b.workout !== null && !own) return json({ error: "not_found" }, 404);
  if (wf.refuse) return json({ error: wf.refuse }, 409);
  if (route === "save") return json({ contactId, workout: view(own ? Object.assign(own, { title: b.title, plan: b.plan }) : workout(contact, String(b.title), String(b.plan))) });
  if (route === "remove") {
    wf.rows = wf.rows.filter((r) => r !== own);
    return json({ contactId, removed: true });
  }
  return json({ contactId, saved: b.sets !== null });
}
