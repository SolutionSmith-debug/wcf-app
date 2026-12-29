import "../styles/cards.css";
import { useId, useRef, useState } from "react";
import { FirstRows } from "../components/FirstRows";
import { LoadError } from "../components/LoadError";
import { OpForm, type Field } from "../components/OpForm";
import { Said } from "../components/Said";
import { Section } from "../components/Section";
import { StackedColumns, type Part } from "../components/charts/StackedColumns";
import { AsTable, Slab } from "../components/charts/parts";
import { CardPdfError, readCardPdf } from "../lib/card-pdf";
import type { CardRead } from "../lib/card-read";
import {
  CARD_NAME_MAX, FIGURES, FIGURE_LABEL, MOST, cardLabel, cardsOf, costByMonth, leftOf, offBy, type BooksDay, type Card, type CardBooks, type CardList, type Figure, type Statement, type StatementSave,
} from "../lib/cards";
import { cardsApi, cardsErrorText } from "../lib/cards-api";
import { monthLabel, plural } from "../lib/development-api";
import { periodMonths, sum } from "../lib/finance";
import { money, shortDate } from "../lib/format";
import { daysLeft } from "../lib/registrations";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";

/** Finances, Card statements: what WCF's credit cards owe, when it is due and what they cost. The Spending role only. */
export function CardsView() {
  const { data, err, retry } = useData<CardList>(cardsApi.list, "cards", { text: cardsErrorText });
  const [now, setNow] = useState<CardList | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [form, setForm] = useState<{ of: Statement | null } | null>(null);
  const d = now ?? data;
  const saved = (x: CardList, words: string) => { setNow(x); setSaid(words); setForm(null); };
  if (!d) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  const all = d.statements, cards = cardsOf(all);
  return (
    <>
      <Said text={said} />
      {cards.length > 0 && <Owed cards={cards} all={all} today={d.today} />}
      <Section id="cards-now" title={cards.length ? "Each card now" : "Card statements"} hint={cards.length ? "From each card's newest statement. This page pays nothing: pay on the card company's own website, then record it here." : undefined}>
        {cards.length === 0 && <p className="empty">No statement has been added yet. Reminders to pay, and to add the next one, start with the first.</p>}
        <ul className="cards-now">{cards.map((c) => <OneCard key={c.end} c={c} today={d.today} onSaved={saved} />)}</ul>
        {form && !form.of ? <StatementForm cards={cards} onSaved={(x) => saved(x, "The statement is added.")} onClose={() => setForm(null)} />
          : <p><button type="button" className="btn-red" onClick={() => { setSaid(null); setForm({ of: null }); }}>Add a statement</button></p>}
      </Section>
      {all.length > 0 && <Cost all={all} today={d.today} />}
      {all.length > 0 && <Books key={all.map((s) => `${s.id}${s.changedOn}`).join()} all={all} />}
      {all.length > 0 && (
        <Section id="cards-all" title="Every statement" count={all.length}>
          {form?.of && <StatementForm key={form.of.id} of={form.of} cards={cards} onSaved={(x, words) => saved(x, words ?? "Saved.")} onClose={() => setForm(null)} />}
          <Every all={all} onOpen={(s) => { setSaid(null); setForm({ of: s }); requestAnimationFrame(() => document.getElementById("cards-all")?.scrollIntoView({ block: "start" })); }} />
        </Section>
      )}
      <Section id="cards-why" title="Why this isn't added to Spending" fold="Every charge on a card is already in QuickBooks.">
        <p>QuickBooks counts each purchase when it is made, and paying the card later isn&rsquo;t new spending. Adding a statement&rsquo;s total to the Spending tab would count the same money twice.</p>
        <p>The statement&rsquo;s file is read on your own computer and never sent or kept here. Only the totals on this page are saved, in Salesforce, with the card&rsquo;s last four digits.</p>
      </Section>
    </>
  );
}

function Owed({ cards, all, today }: { cards: Card[]; all: Statement[]; today: string }) {
  const owed = sum(cards.map((c) => leftOf(c.newest))), year = today.slice(0, 4), mine = all.filter((s) => s.closing.startsWith(year));
  const next = cards.map((c) => c.newest).filter((s) => s.due && !s.paidOn && s.balance > 0).sort((a, b) => a.due!.localeCompare(b.due!))[0];
  return (
    <Slab label="In short" figure={money(owed)} text={`owed on the newest ${cards.length === 1 ? "statement" : "statement of each card"}, less payments recorded here`}
      facts={[
        next ? { figure: shortDate(next.due!), text: <>is the next payment due, for {next.card}</> } : { figure: "None", text: "waiting to be paid" },
        { figure: money(sum(mine.map((s) => s.interest ?? 0))), text: `in interest on statements that closed in ${year}` },
        { figure: money(sum(mine.map((s) => s.fees ?? 0))), text: `in card fees on the same statements` },
      ]} />
  );
}

/** A due date and how near it is. A paid one is settled. */
function Due({ s, today }: { s: Statement; today: string }) {
  if (!s.due) return <>None</>;
  const late = !s.paidOn && s.balance > 0 && s.due < today;
  return <>{shortDate(s.due)} {!s.paidOn && s.balance > 0 && (late ? <span className="tag-overdue">{daysLeft(s.due, today)}</span> : <span className="cards-sub">{daysLeft(s.due, today)}</span>)}</>;
}
const paidWords = (s: Statement): string => (s.paidOn === null ? (s.balance > 0 ? "Not recorded" : "Nothing to pay") : `${money(s.paid)} on ${shortDate(s.paidOn)}`);

function OneCard({ c, today, onSaved }: { c: Card; today: string; onSaved: (d: CardList, words: string) => void }) {
  const s = c.newest, [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const undo = () => {
    setBusy(true);
    setErr(null);
    cardsApi.paid(s.id, s.changedOn, null, null).then((d) => onSaved(d, "That payment is off the record.")).catch((e: unknown) => { setErr(cardsErrorText(e)); setBusy(false); });
  };
  const left = leftOf(s);
  return (
    <li>
      <h3>{cardLabel(c.name, c.end)}{s.last && <> <span className="tag">Closed</span></>}</h3>
      <dl className="facts dates cards-facts">
        <div><dt>New balance on {shortDate(s.closing)}</dt><dd>{money(s.balance)}</dd></div>
        <div><dt>Minimum due</dt><dd>{s.minimum === null ? "Not noted" : money(s.minimum)}</dd></div>
        <div><dt>Payment due</dt><dd><Due s={s} today={today} /></dd></div>
        <div><dt>Paid</dt><dd>{paidWords(s)}{s.paidOn && left > 0 && <span className="cards-sub">{money(left)} of this statement is left</span>}</dd></div>
      </dl>
      {s.remind === "add" && <p className="notice-plain">The next statement should be out. Download it from the card company&rsquo;s website and add it below.</p>}
      {open ? (
        <div className="cards-pay">
          <OpForm fields={[
            { name: "on", label: "Day it was paid", kind: "date", required: true },
            { name: "amount", label: "Amount paid", kind: "number", min: 0.01, max: MOST, step: 0.01, required: true, hint: s.minimum ? `The minimum is ${money(s.minimum)}. The whole balance is ${money(s.balance)}.` : `The whole balance is ${money(s.balance)}.` },
          ]} initial={{ on: today }} submit="Record it" red text={cardsErrorText}
            run={(b) => cardsApi.paid(s.id, s.changedOn, String(b.on), Number(b.amount))} onDone={(d) => { setOpen(false); onSaved(d, "The payment is recorded."); }} />
          <button type="button" className="link-btn" onClick={() => setOpen(false)}>Cancel</button>
        </div>
      ) : s.balance > 0 && (s.paidOn === null
        ? <p><button type="button" className="btn-line" onClick={() => setOpen(true)}>Record the payment<span className="sr-only"> for {cardLabel(c.name, c.end)}</span></button></p>
        : <p><button type="button" className="link-btn" disabled={busy} onClick={undo}>Payment recorded by mistake<span className="sr-only">: {cardLabel(c.name, c.end)}</span></button></p>)}
      {err && <p className="error" role="alert">{err}</p>}
    </li>
  );
}

// ── adding a statement ───────────────────────────────────────────────────────

const FIGURE_HINT: Partial<Record<Figure, string>> = { credits: "Without the minus.", balance: "With a minus if they owe WCF." };
const FIELDS: Field[] = [
  { name: "card", label: "Card", kind: "text", max: CARD_NAME_MAX, required: true, hint: "What staff call it." },
  { name: "end", label: "Last four digits", kind: "text", max: 4, required: true },
  { name: "closing", label: "Closing date", kind: "date", required: true },
  { name: "due", label: "Payment due date", kind: "date", hint: "Needed when anything is owed." },
  ...FIGURES.map((f): Field => ({
    name: f, label: FIGURE_LABEL[f], kind: "number", min: f === "previous" || f === "balance" ? -MOST : 0, max: MOST, step: 0.01, required: f === "balance", ...(FIGURE_HINT[f] ? { hint: FIGURE_HINT[f] } : {}),
  })),
  { name: "last", label: "This card is closed, so no more statements are coming", kind: "check" },
];
/** The figures were typed as they are, and don't add up. Saving the same ones again goes through. */
class NotAdding extends Error {
  constructor(readonly by: number) { super("off"); }
}
const saveText = (e: unknown): string => (e instanceof NotAdding
  ? `These don't add up to the new balance: they are ${money(Math.abs(e.by))} apart. Check them against the statement. If it really says this, press the button again.` : cardsErrorText(e));

const PDF_TEXT: Record<CardPdfError["why"], string> = {
  not_pdf: "That file isn't a PDF. Download the statement as a PDF, or type the totals below.",
  too_big: "That file is too large to be a statement. Pick another one, or type the totals below.",
  locked: "That PDF asks for a password. Save a copy without one, or type the totals below.",
  no_words: "That PDF is a picture with no words in it, so it can't be read. Type the totals below.",
  unread: "That PDF couldn't be read. Type the totals below.",
};
/** What was found, and what the person still has to type. known: the card already has a statement here, so its name is filled in too. */
function readText(r: CardRead, known: boolean): string {
  const missing = [...(r.end ? [] : ["Last four digits"]), ...(r.closing ? [] : ["Closing date"]), ...(r.due ? [] : ["Payment due date"]), ...FIGURES.filter((f) => r[f] === null).map((f) => FIGURE_LABEL[f])];
  if (missing.length >= 9) return "This doesn't look like a statement the app knows, so nothing was filled in. Type the totals below.";
  const off = offBy(r);
  return [missing.length ? `Read, except for: ${missing.join(", ")}. Type ${missing.length === 1 ? "it" : "those"} from the statement.` : "All of it was read.", off === 0 && "The figures add up.",
    r.end && !known && "This card is new here, so give it a name.", "Check each one against the statement before you save."].filter(Boolean).join(" ");
}

function StatementForm({ of, cards, onSaved, onClose }: { of?: Statement; cards: Card[]; onSaved: (d: CardList, words?: string) => void; onClose: () => void }) {
  const id = useId(), asked = useRef("");
  const [read, setRead] = useState<{ n: number; r: CardRead } | null>(null), [busy, setBusy] = useState(false), [told, setTold] = useState<{ ok: boolean; text: string } | null>(null);
  const [sure, setSure] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setTold(null);
    try {
      const r = await readCardPdf(file), known = cards.some((c) => c.end === r.end);
      setRead((x) => ({ n: (x?.n ?? 0) + 1, r }));
      setTold({ ok: true, text: readText(r, known) });
    } catch (e) {
      setTold({ ok: false, text: PDF_TEXT[e instanceof CardPdfError ? e.why : "unread"] });
    } finally {
      setBusy(false);
    }
  };
  const run = (b: Record<string, unknown>) => {
    const s = { ...b, id: of?.id ?? null, seen: of?.changedOn ?? null } as unknown as StatementSave, off = offBy(s), same = JSON.stringify(b);
    if (off && asked.current !== same) { asked.current = same; return Promise.reject(new NotAdding(off)); }
    return cardsApi.save(s);
  };
  const remove = () => {
    setBusy(true);
    cardsApi.remove(of!.id, of!.changedOn).then((d) => onSaved(d, "The statement is off the list.")).catch((e: unknown) => { setTold({ ok: false, text: cardsErrorText(e) }); setBusy(false); });
  };
  const initial = of ?? (read ? { ...read.r, card: cards.find((c) => c.end === read.r.end)?.name ?? "" } : {});
  return (
    <div className="cards-form">
      <h3>{of ? `${cardLabel(of.card, of.end)}, closed ${shortDate(of.closing)}` : "Add a statement"}</h3>
      {!of && (
        <div className="field">
          <label htmlFor={id}>The statement&rsquo;s PDF <span className="opt">(optional)</span></label>
          <p className="hint" id={`${id}-h`}>Sign in on the card company&rsquo;s own website and download it. It is read on this computer and never sent anywhere. Or skip this and type the totals.</p>
          <input id={id} type="file" accept=".pdf,application/pdf" disabled={busy} aria-describedby={`${id}-h`} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
      )}
      {busy && !of && <p role="status">Reading the statement…</p>}
      {told && <p className={told.ok ? "notice-plain" : "error"} role={told.ok ? "status" : "alert"}>{told.text}</p>}
      <OpForm key={of?.id ?? read?.n ?? 0} fields={FIELDS} initial={initial} submit={of ? "Save" : "Add this statement"} red text={saveText} run={run} onDone={(d) => onSaved(d)} />
      <p className="cards-under"><button type="button" className="link-btn" onClick={onClose}>Cancel</button>{of && !sure && <button type="button" className="link-btn" onClick={() => setSure(true)}>Take this statement off the list</button>}</p>
      {of && sure && (
        <div className="cards-sure" role="group" aria-label="Take this statement off the list">
          <p>Take it off the list? Its totals and its payment go with it.</p>
          <button type="button" className="btn-stop" disabled={busy} onClick={remove}>Take it off</button>
          <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
        </div>
      )}
    </div>
  );
}

// ── what the cards cost, and the books ───────────────────────────────────────

const PARTS: Part[] = [{ key: "interest", name: "Interest", tone: 1 }, { key: "fees", name: "Fees", tone: 3 }];

function Cost({ all, today }: { all: Statement[]; today: string }) {
  const months = periodMonths(today, "12m"), rows = costByMonth(all, months), total = sum(rows.flatMap((r) => [r.interest, r.fees]));
  const places = months.map((m) => ({ key: m, long: monthLabel(m, true), short: monthLabel(m).slice(0, 3), tiny: monthLabel(m).slice(0, 1) }));
  const most = rows.reduce((a, r) => (r.interest + r.fees > a.interest + a.fees ? r : a), rows[0]);
  return (
    <Section id="cards-cost" title="What the cards cost" hint="Interest and fees, in the month each statement closed. This is part of what QuickBooks already counts as spent.">
      {total === 0 ? <p className="empty">No interest or fees on the statements of the last 12 months.</p> : (
        <>
          <p className="fin-read"><b>{money(total)}</b> in the last 12 months. Most in {monthLabel(most.month, true)}, {money(sum([most.interest, most.fees]))}.</p>
          <StackedColumns places={places} parts={PARTS} legend value={(p, i) => (p === "interest" ? rows[i].interest : rows[i].fees)} format={money}
            summary={`Interest and card fees by month, last 12 months. ${money(total)} in all, most in ${monthLabel(most.month, true)}.`} />
          <AsTable caption="Interest and card fees by month" head={["Month", "Interest", "Fees", "Total"]}
            rows={[...rows].reverse().map((r) => ({ key: r.month, cells: [monthLabel(r.month, true), money(r.interest), money(r.fees), <b key="t">{money(sum([r.interest, r.fees]))}</b>] }))} />
        </>
      )}
    </Section>
  );
}

function Books({ all }: { all: Statement[] }) {
  const { data: b, err, retry } = useData<CardBooks>(cardsApi.books, "card-books", { text: cardsErrorText });
  const connect = (words: string) => <><p>{words}</p><p><a className="go" href="/finance/spending" onClick={onLink}>Open Spending</a></p></>;
  return (
    <Section id="cards-books" title="Do the books agree?" hint="What each card's newest statements say was owed, against QuickBooks on the same day. It only looks: nothing in QuickBooks changes.">
      {err && <LoadError err={err} retry={retry} />}
      {!b && !err && <p className="empty">Asking QuickBooks…</p>}
      {b?.state === "off" && connect("QuickBooks isn't connected, so there is nothing to compare with. It is connected on the Spending page.")}
      {b?.state === "lapsed" && connect("QuickBooks no longer accepts this app's connection. It has to be connected again on the Spending page.")}
      {b?.state === "down" && <><p className="error" role="alert">QuickBooks didn&rsquo;t answer, so there is nothing to compare with right now.</p>{retry && <p><button type="button" className="btn-line" onClick={retry}>Try again</button></p>}</>}
      {b?.state === "ok" && <Compared all={all} days={b.days} />}
    </Section>
  );
}

function Compared({ all, days }: { all: Statement[]; days: BooksDay[] }) {
  const rows = days.flatMap((d) => { const s = all.find((x) => x.id === d.id); return s ? [{ s, books: d.books, off: d.books === null ? null : sum([d.books, -s.balance]) }] : []; });
  const wrong = rows.filter((r) => r.off), missing = [...new Set(rows.filter((r) => r.books === null).map((r) => cardLabel(r.s.card, r.s.end)))];
  return (
    <>
      <p className="fin-read">{wrong.length ? <><b>{plural(wrong.length, "statement")}</b> {wrong.length === 1 ? "doesn't" : "don't"} match QuickBooks.</> : missing.length === cardsOf(all).length ? <b>None of these is in QuickBooks yet.</b> : <b>{missing.length ? "The ones found in QuickBooks match." : "The books agree with the statements."}</b>}</p>
      <table className="dtable cards-table">
        <thead><tr><th scope="col">Statement</th><th scope="col">On the statement</th><th scope="col">In QuickBooks</th><th scope="col">Difference</th></tr></thead>
        <tbody>
          {rows.map(({ s, books, off }) => (
            <tr key={s.id}>
              <th scope="row" data-label="Statement">{cardLabel(s.card, s.end)}<span className="cards-sub">Closed {shortDate(s.closing)}</span></th>
              <td data-label="On the statement">{money(s.balance)}</td>
              <td data-label="In QuickBooks">{books === null ? <span className="muted">Not found</span> : money(books)}</td>
              <td data-label="Difference">{off === null ? <span className="muted">Not compared</span> : off === 0 ? "None" : <span className="tag tag-miss">{money(Math.abs(off))} {off > 0 ? "more" : "less"} in QuickBooks</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {wrong.length > 0 && <p className="hint">Less in QuickBooks often means the bank feed stopped or charges are waiting to be added there. A purchase made just before the closing date can also land on the next statement.</p>}
      {missing.length > 0 && <p className="hint">Not found: {missing.join("; ")}. QuickBooks had no balance that day on a credit card account with those four digits in its name.</p>}
    </>
  );
}

function Every({ all, onOpen }: { all: Statement[]; onOpen: (s: Statement) => void }) {
  const cell = (n: number | null) => (n === null ? <span className="muted">Not noted</span> : money(n));
  return (
    <FirstRows rows={all} what="statements" first={12}>
      {(shown) => (
        <table className="dtable cards-table">
          <thead><tr><th scope="col">Closed</th><th scope="col">Card</th><th scope="col">New charges</th><th scope="col">Interest and fees</th><th scope="col">New balance</th><th scope="col">Paid</th><th scope="col"><span className="sr-only">Change it</span></th></tr></thead>
          <tbody>
            {shown.map((s) => (
              <tr key={s.id}>
                <th scope="row" data-label="Closed">{shortDate(s.closing)}</th>
                <td data-label="Card">{cardLabel(s.card, s.end)}{!!offBy(s) && <span className="cards-sub">Its figures don&rsquo;t add up</span>}</td>
                <td data-label="New charges">{cell(s.charges)}</td>
                <td data-label="Interest and fees">{s.interest === null && s.fees === null ? cell(null) : money(sum([s.interest ?? 0, s.fees ?? 0]))}</td>
                <td data-label="New balance">{money(s.balance)}</td>
                <td data-label="Paid">{paidWords(s)}</td>
                <td><button type="button" className="link-btn" onClick={() => onOpen(s)}>Open<span className="sr-only"> {cardLabel(s.card, s.end)}, closed {shortDate(s.closing)}</span></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </FirstRows>
  );
}
