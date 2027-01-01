// Made-up grant answers for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with (WCF_AppGrantAnswers).
// They are about a walking club that doesn't exist. Not one word, name or number here is WCF's.

import { questionOf, yearKey } from "../src/lib/grant-answers";
import { addDays } from "../src/lib/format";
import { todayEt } from "./mock";
import { SalesforceError } from "./salesforce";

interface Row { id: string; key: string; part: string; question: string; answer: string | null; short: string | null; source: string | null; asOf: string | null; note: string | null; check: boolean; confirmed: boolean; changedOn: string; changedBy: string }

/** Every version, the newest last. off: keys that came off the list. */
let rows: Row[] | null = null, made = 9700;
const off = new Set<string>(), presses = new Map<string, string>();
const nextId = () => `a0XSAMPLE${String(++made).padStart(7, "0")}`;

function build(): Row[] {
  const d = (n: number) => addDays(todayEt(), n), last = Number(todayEt().slice(0, 4)) - 1, at = new Date().toISOString();
  const row = (key: string, answer: string | null, source: string | null, daysAgo: number | null, more: Partial<Row> = {}): Row => ({
    id: nextId(), key, part: questionOf(key)?.part ?? "money", question: questionOf(key)?.label ?? "", answer, short: null, source, asOf: daysAgo === null ? null : d(-daysAgo), note: null, check: false, confirmed: true, changedOn: at, changedBy: "Sample Staff", ...more,
  });
  const papers = "Sample incorporation papers", site = "Sample website, home page", year = (y: number, f: Record<string, number>, check = false) =>
    row(yearKey(y), JSON.stringify(f), `Sample tax return for ${y}`, 90, { question: `Figures for ${y}`, check, confirmed: !check, note: check ? "The cost lines miss the total by $5. Ask the bookkeeper." : null });
  return [
    row("legal-name", "Sample Ridge Walking Club Inc.", papers, 40), row("ein", "00-0000000", papers, 40), row("tax-status", "501(c)(3)", "Sample IRS letter", 40), row("exempt-on", "2019-03-04", "Sample IRS letter", 40),
    row("street", "12 Sample Trail", site, 20), row("suite", "Hut 3", site, 20), row("city", "Sampleton", site, 20), row("state", "VT", site, 20), row("zip", "00000", site, 20),
    row("phone", "555-0100", site, 420, { confirmed: false }), row("email", "hello@samplewalkers.example", site, 20), row("website", "www.samplewalkers.example", site, 20),
    row("contact-name", null, null, null, { note: "Ada or Ben. Ask at the next meeting who wants to take the calls." }),
    row("area", "Regional: the four towns around Sample Ridge", site, 410, { changedOn: `${d(-300)}T15:00:00.000Z` }),
    row("focus", "Walking, paths and the outdoors. Volunteers lead a guided walk every week of the year, mend the paths and lend boots to anyone who needs a pair.", site, 20, { short: "Walking and the outdoors." }),
    row("served", "About 240", "Sample sign-in sheets, added up", 15, { check: true, confirmed: false, note: "This counts everyone who walked. A form that asks for new walkers only needs its own count." }),
    row("outcomes", "Of 60 regular walkers asked in the spring, 41 said they walk more than they did a year ago.", "Sample spring survey", 200),
    year(last, { revenue: 48200, programs: 33800, admin: 6100, fundraising: 5195, employees: 1 }, true),
    year(last - 1, { revenue: 39900, programs: 30900, admin: 6300, fundraising: 4000, employees: 1 }),
    row("paper-statements", "In the shared drive, folder Sample Papers, one file for each year.", "Sample office", 60),
    row("own-sample-snacks", "Yes. Volunteers bring fruit and water to every walk.", "Sample office", 60, { part: "org", question: "Do you feed people?", confirmed: false }),
  ];
}
const store = (): Row[] => (rows ??= build());
const now = (key: string): Row | undefined => (off.has(key) ? undefined : store().filter((r) => r.key === key).at(-1));

export const sampleAnswers = () => ({ answers: [...new Set(store().map((r) => r.key))].flatMap((k) => now(k) ?? []) });
export const sampleEarlier = (key: string) => ({ answers: store().filter((r) => r.key === key && r !== now(key)).reverse() });
/** The same rules as WCF_AppGrantAnswers. */
export function sampleAnswerSave(b: { key: string; part: string; question: string; answer: string | null; short: string | null; source: string | null; asOf: string | null; note: string | null; check: boolean; confirmed: boolean; seen: string | null; press: string }) {
  const had = presses.get(b.press);
  if (had) return { answer: store().find((r) => r.id === had) };
  if ((now(b.key)?.id ?? null) !== b.seen) throw new SalesforceError("bad_request", "sample", "changed");
  const { seen: _, press, ...said } = b, r: Row = { ...said, id: nextId(), changedOn: new Date().toISOString(), changedBy: "Sample Staff" };
  store().push(r);
  off.delete(b.key);
  presses.set(press, r.id);
  return { answer: r };
}
export function sampleAnswerOff(key: string, seen: string): void {
  if (now(key)?.id !== seen) throw new SalesforceError("bad_request", "sample", "changed");
  off.add(key);
}
