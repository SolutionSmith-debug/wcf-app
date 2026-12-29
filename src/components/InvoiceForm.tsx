import { useId, useRef, useState, type FormEvent } from "react";
import { sum } from "../lib/finance";
import { money, typedAmount } from "../lib/format";
import { INV_MAX as MAX, billable, hasLongNumber, isMoney, nightLabel, type Invoice, type InvoiceDesk, type LineInput } from "../lib/invoices";
import { invoiceErrorText, invoicesApi } from "../lib/invoices-api";

interface TypedLine { id: number; night: string; day: string; units: string; rate: string; amount: string }
type LinePart = Exclude<keyof TypedLine, "id">;
type Head = Record<"vendor" | "number" | "issued" | "cohort" | "adjustment" | "adjustWhy" | "total" | "why", string>;
const cents = (n: number): string => n.toFixed(2);
/** An adjustment can be typed with a minus. */
const typed = (s: string): number => (s.trim().startsWith("-") ? -typedAmount(s.trim().slice(1)) : typedAmount(s));
const nightOf = (key: string): Pick<LineInput, "week" | "again"> => { const [week, again] = key.split("-").map(Number); return { week, again }; };

/** An invoice, typed as it is printed. Nothing is filled in from the class records: what differs from them is the point. */
export function InvoiceForm({ desk, was, onSaved, onClose }: { desk: InvoiceDesk; was?: Invoice; onSaved: (d: InvoiceDesk) => void; onClose: () => void }) {
  const base = useId(), box = useRef<HTMLFormElement>(null), made = useRef(was?.lines.length ?? 1);
  const [h, setH] = useState<Head>({
    vendor: was?.vendor ?? "", number: was?.number ?? "", issued: was?.issued ?? "", cohort: was?.cohortId ?? "", adjustment: was?.adjustment ? cents(was.adjustment) : "", adjustWhy: was?.adjustWhy ?? "", total: was ? cents(was.total) : "", why: "",
  });
  const [lines, setLines] = useState<TypedLine[]>(was?.lines.map((l, id) => ({ id, night: `${l.week}-${l.again}`, day: l.day, units: String(l.units), rate: cents(l.rate), amount: cents(l.amount) })) ?? [{ id: 0, night: "", day: "", units: "1", rate: "", amount: "" }]);
  const [err, setErr] = useState<{ field: string; text: string } | null>(null), [busy, setBusy] = useState(false);
  const id = (k: string) => `${base}-${k}`, nights = billable(desk.classes.find((c) => c.id === h.cohort));
  const names = [...new Set([...desk.rates, ...desk.invoices].map((x) => x.vendor))].sort((a, b) => a.localeCompare(b));
  const wrong = (k: string) => (err?.field === k ? { "aria-invalid": true as const, "aria-describedby": id("err") } : {});
  const stop = (field: string, words: string) => { setErr({ field, text: words }); window.requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus()); };

  const add = () => {
    const last = lines.at(-1), next = last ? nights[nights.findIndex((n) => `${n.week}-${n.again}` === last.night) + 1] : undefined, line = made.current++;
    // The next class at the same rate. Its day is always typed from the invoice.
    setLines([...lines, { id: line, night: last?.night && next ? `${next.week}-${next.again}` : "", day: "", units: last?.units ?? "1", rate: last?.rate ?? "", amount: last?.amount ?? "" }]);
    window.requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-field="night-${line}"]`)?.focus());
  };
  const edit = (line: number, k: LinePart, v: string) => setLines(lines.map((l) => (l.id === line ? { ...l, [k]: v } : l)));

  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (!/\p{L}.*\p{L}/u.test(h.vendor)) return stop("vendor", "Type the instructor’s name.");
    if (!h.number.trim()) return stop("number", "Type the number printed on the invoice.");
    if (!h.issued || h.issued > desk.today) return stop("issued", "Give the date printed on the invoice. It can’t be in the future.");
    if (!h.cohort) return stop("cohort", "Pick the class it is for.");
    const out: LineInput[] = [];
    for (const [n, l] of lines.entries()) {
      const units = typedAmount(l.units), rate = typedAmount(l.rate), amount = typedAmount(l.amount), at = `Line ${n + 1}: `;
      if (!l.night) return stop(`night-${l.id}`, `${at}pick the class it is for.`);
      if (!l.day || l.day > desk.today) return stop(`day-${l.id}`, `${at}give the day the invoice says. It can’t be in the future.`);
      if (!isMoney(units) || units <= 0 || units > MAX.units) return stop(`units-${l.id}`, `${at}give the units, such as 1.`);
      if (!isMoney(rate)) return stop(`rate-${l.id}`, `${at}give the rate in dollars and cents.`);
      if (!isMoney(amount)) return stop(`amount-${l.id}`, `${at}give the amount in dollars and cents.`);
      out.push({ ...nightOf(l.night), day: l.day, units, rate, amount });
    }
    const adjustment = h.adjustment.trim() ? typed(h.adjustment) : 0, total = typedAmount(h.total);
    if (!isMoney(adjustment, true)) return stop("adjustment", "Give the adjustment in dollars and cents, with a minus if it was taken off.");
    if ((adjustment !== 0) !== !!h.adjustWhy.trim()) return stop(adjustment ? "adjustWhy" : "adjustment", "An adjustment needs an amount and what it is for. Leave both empty when there is none.");
    if (!isMoney(total)) return stop("total", "Give the total printed on the invoice.");
    if (was && !h.why.trim()) return stop("why", "Say why you are changing it.");
    const long = (["vendor", "adjustWhy", "why"] as const).find((k) => hasLongNumber(h[k]));
    if (long) return stop(long, "Take the long number out. Never type a bank account, a card or a tax number here.");
    setErr(null);
    setBusy(true);
    try {
      onSaved(await invoicesApi.save({
        id: was?.id ?? null, vendor: h.vendor.trim(), number: h.number.trim(), issued: h.issued, cohort: h.cohort, total, adjustment, adjustWhy: h.adjustWhy.trim() || null, lines: out, why: was ? h.why.trim() : null, seen: was?.changedOn ?? null,
      }));
    } catch (x) {
      setErr({ field: "", text: invoiceErrorText(x) });
      setBusy(false);
    }
  };

  const input = (k: keyof Head, label: string, more: { hint?: string; type?: "date"; max?: number; money?: boolean; optional?: boolean; list?: boolean } = {}) => (
    <div className="field">
      <label htmlFor={id(k)}>{label}{more.optional && <span className="opt"> (optional)</span>}</label>
      {more.hint && <p className="hint" id={id(`${k}-h`)}>{more.hint}</p>}
      <input id={id(k)} data-field={k} type={more.type ?? "text"} inputMode={more.money ? "decimal" : undefined} autoComplete="off" list={more.list ? id("names") : undefined} max={more.type ? desk.today : undefined} maxLength={more.type ? undefined : more.max ?? 14}
        value={h[k]} onChange={(e) => setH({ ...h, [k]: e.target.value })} aria-describedby={more.hint ? id(`${k}-h`) : undefined} {...wrong(k)} />
    </div>
  );
  const box1 = (l: TypedLine, k: Exclude<LinePart, "night">, label: string) => (
    <div className="field">
      <label htmlFor={id(`${k}-${l.id}`)}>{label}</label>
      <input id={id(`${k}-${l.id}`)} data-field={`${k}-${l.id}`} type={k === "day" ? "date" : "text"} inputMode={k === "day" ? undefined : "decimal"} autoComplete="off" max={k === "day" ? desk.today : undefined} maxLength={k === "day" ? undefined : 14}
        value={l[k]} onChange={(e) => edit(l.id, k, e.target.value)} {...wrong(`${k}-${l.id}`)} />
    </div>
  );
  const amounts = lines.map((l) => typedAmount(l.amount)), adjusted = h.adjustment.trim() ? typed(h.adjustment) : 0, adds = [...amounts, adjusted].every(Number.isFinite) ? sum([...amounts, adjusted]) : null;
  return (
    <form ref={box} className="stack inv-form" onSubmit={(e) => void go(e)} onChange={() => setErr(null)} noValidate>
      <h3>{was ? `Change invoice ${was.number}` : "Add an invoice"}</h3>
      <p className="hint">Type what the invoice says, also where it looks wrong. The page then shows what doesn&rsquo;t agree. Never type a bank account or a tax number.</p>
      <div className="inv-grid">
        {input("vendor", "Instructor", { max: MAX.vendor, list: true })}
        {input("number", "Invoice number", { max: MAX.number })}
        {input("issued", "Date on the invoice", { type: "date" })}
        <div className="field">
          <label htmlFor={id("cohort")}>Class</label>
          <select id={id("cohort")} data-field="cohort" value={h.cohort} onChange={(e) => { setH({ ...h, cohort: e.target.value }); setLines(lines.map((l) => ({ ...l, night: "" }))); }} {...wrong("cohort")}>
            <option value="">Choose</option>
            {desk.classes.filter((c) => c.id === h.cohort || billable(c).length > 0).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>
      <datalist id={id("names")}>{names.map((n) => <option key={n} value={n} />)}</datalist>
      {lines.map((l, n) => (
        <fieldset key={l.id} className="inv-line">
          <legend>Line {n + 1}</legend>
          <div className="field">
            <label htmlFor={id(`night-${l.id}`)}>Which class</label>
            <select id={id(`night-${l.id}`)} data-field={`night-${l.id}`} value={l.night} disabled={!h.cohort} onChange={(e) => edit(l.id, "night", e.target.value)} {...wrong(`night-${l.id}`)}>
              <option value="">{h.cohort ? "Choose" : "Pick the class above first"}</option>
              {nights.map((x) => <option key={`${x.week}-${x.again}`} value={`${x.week}-${x.again}`}>{nightLabel(x)}</option>)}
            </select>
          </div>
          {box1(l, "day", "Day on the invoice")}
          {box1(l, "units", "Units")}
          {box1(l, "rate", "Rate")}
          {box1(l, "amount", "Amount")}
          {lines.length > 1 && <button type="button" className="link-btn" onClick={() => setLines(lines.filter((x) => x.id !== l.id))}>Take off<span className="sr-only"> line {n + 1}</span></button>}
        </fieldset>
      ))}
      {lines.length < MAX.lines && <p><button type="button" className="btn-line" onClick={add}>Add another line</button></p>}
      <div className="inv-grid">
        {input("adjustment", "Adjustment", { money: true, optional: true, hint: "With a minus if it was taken off." })}
        {input("adjustWhy", "What the adjustment is for", { max: MAX.words, optional: true })}
        {input("total", "Total on the invoice", { money: true, hint: adds === null ? "As it is printed." : `As it is printed. The lines typed here add up to ${money(adds)}.` })}
      </div>
      {was && input("why", "Why are you changing it?", { max: MAX.words })}
      {err && <p className="error" role="alert" id={id("err")}>{err.text}</p>}
      <p className="form-actions"><button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : was ? "Save the change" : "Add this invoice"}</button><button type="button" className="btn-line" onClick={onClose}>Cancel</button></p>
    </form>
  );
}
