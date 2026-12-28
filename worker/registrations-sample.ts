// Made-up state registrations for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with
// (WCF_AppRegistrations). Every number, date, fee and note is invented: none of it is about WCF or true of any state.

import { REMIND_DAYS, type FilingSave, type RegistrationSave } from "../src/lib/registrations";
import { addDays } from "../src/lib/format";
import { todayEt } from "./mock";
import { SalesforceError } from "./salesforce";

type Filed = { id: string; on: string; confirmation: string | null; dueWas: string | null; by: string };
type Row = Omit<RegistrationSave, "id" | "seen"> & { id: string; filings: Filed[]; changedOn: string; changedBy: string };

let rows: Row[] | null = null, made = 9300;
const keys = new Map<string, string>();
const nextId = () => `a0XSAMPLE${String(++made).padStart(7, "0")}`;

function build(): Row[] {
  const d = (n: number) => addDays(todayEt(), n), at = new Date().toISOString();
  const row = (kind: Row["kind"], place: string, standing: Row["standing"], due: string | null, more: Partial<Row> = {}): Row => ({
    id: nextId(), kind, place, standing, due, number: `SAMPLE-${made}`, next: null, fee: "$25", how: "Online", signers: "One officer", review: "no", notes: null, filings: [], changedOn: at, changedBy: "Sample Staff", ...more,
  });
  const filed = (n: number, confirmation: string | null, dueWas: number): Filed => ({ id: nextId(), on: d(n), confirmation, dueWas: d(dueWas), by: "Sample Staff" });
  return [
    row("charity", "OH", "fix", d(-40), { next: "Call the state and ask what is missing", fee: "$15, plus $100 if late", signers: "Two officers sign by email", review: "likely", notes: "Checked on the state's search page: not listed.\n\nOur last filing came back without the review." }),
    row("charity", "KS", "good", d(12), { next: "Get both signatures", how: "By mail", signers: "Two officers sign the paper", fee: "$25" }),
    row("charity", "VT", "good", d(48), { next: "Start the form", fee: "No fee", review: "maybe" }),
    row("charity", "GA", "none", null, { number: null, next: "First registration. Decide who signs", fee: "$35", signers: "One officer, with a notary", review: null }),
    row("charity", "AZ", "decide", null, { number: null, next: "Read the rule and decide if it applies", fee: null, how: null, signers: null, review: null }),
    row("charity", "NH", "waiting", d(18), { filings: [filed(-9, "Sample receipt 5512", 18)] }),
    row("charity", "OR", "waiting", d(-70), { next: "Ask if the mailing arrived", how: "By mail", filings: [filed(-75, null, -70)] }),
    ...([["AL", 95], ["CO", 230], ["CT", 330], ["HI", 140], ["KY", 180], ["ME", 331], ["MD", 185], ["MN", 200], ["NM", 186], ["OK", 332], ["SC", 141], ["TN", 187], ["WA", 333], ["WI", 215]] as const).map(([p, n]) =>
      row("charity", p, "good", d(n), { review: n % 5 === 0 ? "likely" : "no", filings: [filed(n - 372, `Sample receipt ${made}`, n - 365)] })),
    row("charity", "MT", "off", null, { number: null, fee: null, how: null, signers: null, next: null, notes: "Sample note: this place asks for the corporate report only." }),
    row("corporate", "ND", "good", d(35), { fee: "$10", next: "Can be filed now" }),
    row("corporate", "MT", "good", d(108), { fee: "$20" }),
    row("corporate", "FL", "good", d(124), { fee: "$60", filings: [filed(-340, "Sample receipt 1180", -241)] }),
  ];
}
const store = (): Row[] => (rows ??= build());

/** The same rule as WCF_AppRegistrations.remind. */
function remind(r: Row): "due" | "answer" | null {
  if (r.standing === "off") return null;
  const f = r.standing === "waiting" ? r.filings[0] : undefined, today = todayEt();
  if (r.due && r.due <= addDays(today, REMIND_DAYS) && f?.dueWas !== r.due) return "due";
  return f && addDays(f.on, REMIND_DAYS) <= today ? "answer" : null;
}
const told = ({ filings, ...r }: Row) => ({ ...r, filedOn: filings[0]?.on ?? null, confirmation: filings[0]?.confirmation ?? null, remind: remind({ ...r, filings }) });
const find = (id: unknown): Row => {
  const r = store().find((x) => x.id === id);
  if (!r) throw new SalesforceError("not_found", "sample");
  return r;
};

export const sampleRegistrations = () => ({ registrations: store().map(told) });
export const sampleRegistration = (id: unknown) => { const r = find(id); return { registration: told(r), filings: r.filings }; };
/** For Home and Everything waiting, as WCF_AppRegistrations.waiting answers. */
export const sampleRegistrationsWaiting = () => store().flatMap((r) => {
  const why = remind(r);
  return why ? [{ id: r.id, place: r.place, kind: r.kind, why, due: why === "due" ? r.due : null, since: why === "due" ? null : r.filings[0].on }] : [];
});

const no = (code: string) => new SalesforceError("bad_request", "sample", code);
export function sampleRegistrationSave(step: "save" | "filed" | "unfile", body: Record<string, unknown>): unknown {
  const key = String(body.key), had = keys.get(key), touch = { changedOn: new Date().toISOString(), changedBy: "Sample Staff" };
  if (body.key && had) return sampleRegistration(had);
  let r: Row;
  if (step === "save") {
    const { id, seen, key: _key, ...rest } = body as unknown as RegistrationSave & { key: string };
    if (id) {
      r = find(id);
      if (seen !== r.changedOn) throw no("changed");
      Object.assign(r, rest, touch);
    } else {
      if (store().some((x) => x.kind === rest.kind && x.place === rest.place)) throw no("exists");
      r = { ...rest, id: nextId(), filings: [], ...touch };
      store().push(r);
    }
  } else {
    r = find(body.id);
    if (step === "filed") {
      const f = body as unknown as FilingSave;
      r.filings = [{ id: nextId(), on: f.on, confirmation: f.confirmation, dueWas: r.due, by: "Sample Staff" }, ...r.filings].sort((a, b) => b.on.localeCompare(a.on));
      Object.assign(r, { standing: f.standing, due: f.due ?? r.due, next: f.next }, touch);
    } else {
      if (!r.filings.some((f) => f.id === body.filing)) throw new SalesforceError("not_found", "sample");
      r.filings = r.filings.filter((f) => f.id !== body.filing);
    }
  }
  if (body.key) keys.set(key, r.id);
  return sampleRegistration(r.id);
}
