// A stand-in for WCF_MemberLeaderboard: answers the way the Apex class does, plus a few things it should never send.
import { json } from "./member-helpers";
import { LEADER_BASE } from "../worker/proof-store";

export { LEADER_BASE };
interface Row { id: string; member: string; event: string; list: string; mark: number; date: string; state: string; reason: string | null; key: string | null; type?: string }
export const lf = {
  rows: [] as Row[],
  /** Which leaderboard each Contact is on: "graduates", or a class by name. */
  on: {} as Record<string, string>,
  sent: [] as { route: string; contact: string | null; body: Record<string, unknown> }[],
  /** Answer as if someone else had asked. */
  answerFor: null as string | null,
  /** Refuse the next send with this. */
  no: null as [number, string] | null,
};
export const resetLeaders = () => Object.assign(lf, { rows: [], on: {}, sent: [], answerFor: null, no: null });
let n = 0;
export const leaderId = () => `a5RWK00000${String(++n).padStart(4, "0")}AAAA`;
const NAMES = [["Ann", "E"], ["Bo", "E"], ["Cy", "F"]];

export function leaderFake(u: URL, init?: RequestInit): Response {
  const get = (init?.method ?? "GET") === "GET", route = u.pathname.slice(LEADER_BASE.length + 1);
  const body = get ? Object.fromEntries(u.searchParams) : (JSON.parse(String(init?.body)) as Record<string, unknown>);
  const contact = typeof body.contact === "string" ? body.contact : null, contactId = lf.answerFor ?? contact;
  lf.sent.push({ route, contact, body });
  if (route === "proofs") return json({ keys: lf.rows.flatMap((r) => r.key ?? []) });
  if (route === "remove") {
    const i = lf.rows.findIndex((r) => r.id === body.result && r.member === contact);
    return i < 0 ? json({ error: "not_found" }, 404) : json({ contactId, removed: true, key: lf.rows.splice(i, 1)[0]!.key });
  }
  const people = [...new Set(lf.rows.map((r) => r.member))].sort();
  if (route === "board") {
    return json({
      contactId, board: contact && lf.on[contact] ? (lf.on[contact] === "graduates" ? "graduates" : "class") : null, cohort: "a0YWK0000000LEAKAA",
      rows: lf.rows.filter((r) => r.state === "Posted" && contact && lf.on[contact] && lf.on[r.member] === lf.on[contact]).map((r) => ({
        first: NAMES[people.indexOf(r.member)]![0], initial: NAMES[people.indexOf(r.member)]![1], event: r.event, list: r.list, mark: r.mark, date: r.date, me: r.member === contact,
        photo: "069WK0000000LEADAA", id: r.id, member: r.member, lastName: "Example", proofKey: "proof/leak", decidedBy: "Pat Staff",
      })),
      mine: lf.rows.filter((r) => r.member === contact).map((r) => ({ id: r.id, event: r.event, list: r.list, mark: r.mark, date: r.date, state: r.state, reason: r.reason, proofKey: r.key, decidedBy: "Pat Staff" })),
    });
  }
  if (!contact || !lf.on[contact]) return json({ error: "no_board" }, 403);
  if (lf.no) return json({ error: lf.no[1] }, lf.no[0]);
  if (route === "room") return json({ contactId, room: true });
  lf.rows.push({ id: leaderId(), member: contact, event: String(body.event), list: String(body.list), mark: Number(body.mark), date: String(body.date), state: "Waiting", reason: null, key: String(body.key), type: String(body.type) });
  return json({ contactId, sent: true });
}
