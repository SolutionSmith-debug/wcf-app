// Made-up card statements for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with (WCF_AppCards).
// Every card, digit, date and amount is invented: none of it is about WCF.

import { cardsOf, type CardBooks, type Statement, type StatementSave } from "../src/lib/cards";
import { sum } from "../src/lib/finance";
import { addDays } from "../src/lib/format";
import { todayEt } from "./mock";
import { SalesforceError } from "./salesforce";

type Row = Omit<Statement, "remind">;
let rows: Row[] | null = null, made = 9500;
const keys = new Map<string, string>();
const nextId = () => `a0XSAMPLE${String(++made).padStart(7, "0")}`;
/** A month on, as Salesforce counts one: Jan 31 goes to the end of February. */
function monthOn(day: string, n = 1): string {
  const [y, m, d] = day.split("-").map(Number), last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

function build(): Row[] {
  const out: Row[] = [], at = new Date().toISOString();
  const year = (card: string, end: string, closed: number, start: number, charged: (i: number) => number, paidIn: (balance: number, i: number) => number, count = 12) => {
    let owed = start;
    const first = monthOn(addDays(todayEt(), -closed), 1 - count);
    for (let i = 0, before = 0; i < count; i++) {
      const closing = monthOn(first, i), charges = charged(i), interest = owed - before > 0 && i ? sum([Math.round((owed - before) * 2) / 100]) : 0, fees = i === 4 ? 95 : i % 5 === 3 ? 29 : 0;
      const balance = sum([owed, -before, charges, fees, interest]), pays = sum([paidIn(balance, i)]), newest = i === count - 1;
      out.push({ id: nextId(), card, end, closing, previous: owed, credits: before, charges, fees, interest, balance, minimum: Math.min(balance, 40), due: addDays(closing, 25),
        paidOn: newest ? null : addDays(closing, 20), paid: newest ? null : pays, last: false, changedOn: at, changedBy: "Sample Staff" });
      owed = balance; before = pays;
    }
  };
  year("Sample Travel Card", "1234", 17, 1420.5, (i) => 610 + ((i * 7) % 5) * 85.25, (b, i) => (i % 3 === 1 ? b : Math.round(b * 0.6)));
  year("Sample Office Card", "9876", 36, 300, (i) => 240 + ((i * 3) % 4) * 41.1, (b) => b, 9);
  // Nobody has added this card's newest one, and the last one was paid.
  const office = cardsOf(out.filter((s) => s.end === "9876").reverse() as Statement[])[0].newest;
  Object.assign(office, { paidOn: addDays(office.closing, 21), paid: office.balance });
  return out;
}
const store = (): Row[] => (rows ??= build()).sort((a, b) => b.closing.localeCompare(a.closing) || a.end.localeCompare(b.end));

/** The same rule as WCF_AppCards.remind, for each card's newest statement. */
function told(): Statement[] {
  const today = todayEt(), all = store();
  return all.map((s) => {
    const newest = all.find((x) => x.end === s.end) === s, pay = s.balance > 0 && s.due !== null && s.paidOn === null && s.due <= addDays(today, 10);
    return { ...s, remind: !newest ? null : pay ? "pay" : !s.last && addDays(monthOn(s.closing), 3) <= today ? "add" : null };
  });
}
export const sampleCards = () => ({ statements: told() });
/** For Home and Everything waiting, as WCF_AppCards.waiting answers. */
export const sampleCardsWaiting = () => told().flatMap((s) => (s.remind
  ? [{ id: s.id, card: s.card, end: s.end, why: s.remind, due: s.remind === "pay" ? s.due : null, since: s.remind === "pay" ? null : addDays(monthOn(s.closing), 3) }] : []));
/** One agrees, one is short, one card isn't in the books. */
export const sampleBooks = (compared: Statement[]): CardBooks => ({ state: "ok", days: compared.map((s) => ({ id: s.id, books: s.end !== "1234" ? null : s.closing === compared.find((x) => x.end === "1234")!.closing ? sum([s.balance, -86.4]) : s.balance })) });

const no = (code: string) => new SalesforceError("bad_request", "sample", code);
export function sampleCardSave(step: "save" | "paid" | "remove", body: Record<string, unknown>): unknown {
  const key = String(body.key), had = keys.get(key), touch = { changedOn: new Date().toISOString(), changedBy: "Sample Staff" };
  if (body.key && had) return { id: had, ...sampleCards() };
  const s = body.id ? store().find((x) => x.id === body.id) : undefined;
  if (body.id && !s) throw new SalesforceError("not_found", "sample");
  if (s && body.seen !== s.changedOn) throw no("changed");
  let id = s?.id ?? "";
  if (step === "save") {
    const { id: _id, seen: _seen, key: _key, ...rest } = body as unknown as StatementSave & { key: string };
    if (store().some((x) => x !== s && x.end === rest.end && x.closing === rest.closing)) throw no("exists");
    if (s) Object.assign(s, rest, touch);
    else {
      id = nextId();
      store().push({ ...rest, balance: rest.balance!, id, paidOn: null, paid: null, ...touch });
    }
  } else if (step === "paid") Object.assign(s!, { paidOn: body.on, paid: body.amount }, touch);
  else rows = store().filter((x) => x !== s);
  if (body.key) keys.set(key, id);
  return { id, ...sampleCards() };
}
