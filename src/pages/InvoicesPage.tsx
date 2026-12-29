import "../styles/invoices.css";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { FirstRows } from "../components/FirstRows";
import { InvoiceForm } from "../components/InvoiceForm";
import { LoadError } from "../components/LoadError";
import { OpForm } from "../components/OpForm";
import { Said } from "../components/Said";
import { Section } from "../components/Section";
import { nightName, recordsHref } from "../lib/class-records";
import { money, shortDate } from "../lib/format";
import {
  INV_MAX as MAX, STANDING_LABEL, changedLabel, flagsOf, hasLongNumber, invoiceAnchor, isOpen, isStop, lineText, standing, wholeText,
  type ClassRate, type Invoice, type InvoiceDesk, type InvoiceStep, type Outcome, type RateSave, type Standing, type StepKind,
} from "../lib/invoices";
import { invoiceErrorText, invoicesApi } from "../lib/invoices-api";
import { useMyTrack } from "../lib/my-track";
import { onLink } from "../lib/router";
import { offered } from "../lib/tracks";
import { useData } from "../lib/useData";

type Done = (d: InvoiceDesk, words: string) => void;
/** Home and Everything waiting link to one invoice, which opens it. */
const linked = (): string | null => /^#inv-(\w{15,18})$/.exec(location.hash)?.[1] ?? null;

/** Finances, Instructor invoices: what an instructor bills for, held against the record of each class. The Spending role only. */
export function InvoicesView() {
  const { data, err, retry } = useData<InvoiceDesk>(invoicesApi.list, "invoices", { text: invoiceErrorText });
  const [now, setNow] = useState<InvoiceDesk | null>(null), [said, setSaid] = useState<string | null>(null), [adding, setAdding] = useState(false), [open, setOpen] = useState<string | null>(linked);
  const d = now ?? data, ready = d !== null;
  useEffect(() => { const id = linked(); if (ready && id) document.getElementById(invoiceAnchor(id))?.scrollIntoView({ block: "start" }); }, [ready]);
  if (!d) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  const done: Done = (x, words) => { setNow(x); setSaid(words); setAdding(false); };
  const newest = [...d.invoices].reverse(), waiting = newest.filter(isOpen), settled = newest.filter((i) => !isOpen(i));
  const list = (rows: Invoice[]) => (
    <ul className="rows inv-list">
      {rows.map((i) => <Row key={i.id} i={i} d={d} open={open === i.id} onOpen={() => { setSaid(null); setOpen(open === i.id ? null : i.id); }} onDone={done} />)}
    </ul>
  );
  return (
    <>
      <Said text={said} />
      <Section id="inv-now" title="To settle" count={waiting.length} hint="Each line is held against the record of that class and the approved rate.">
        {waiting.length ? list(waiting) : <p className="empty">Nothing to settle right now.</p>}
        {adding ? <InvoiceForm desk={d} onClose={() => setAdding(false)} onSaved={(x) => { done(x, "The invoice is added. It is open below, with what was found."); setOpen(x.invoices.at(-1)?.id ?? null); }} />
          : <p className="form-actions"><button type="button" className="btn-red" onClick={() => { setSaid(null); setAdding(true); }}>Add an invoice</button></p>}
      </Section>
      {settled.length > 0 && <Section id="inv-done" title="Settled" count={settled.length} hint="Paid, or sent back to the instructor."><FirstRows rows={settled} what="invoices" first={12}>{list}</FirstRows></Section>}
      <Rates d={d} onDone={done} />
      <Section id="inv-why" title="What a check here means" fold="It approves no rate and no payment, and it pays nobody.">
        <p>&ldquo;Everything agrees&rdquo; says that each class on the invoice was taught, that two people checked its record, that nobody billed for it before, and that the rate is one WCF approved. Whoever approves payments still decides, outside the app.</p>
        <p>Paying an instructor is already in QuickBooks, so nothing here is added to Spending. Keep the invoice itself where WCF keeps its bills: only what is typed here is saved, in Salesforce.</p>
      </Section>
    </>
  );
}

const StandingTag = ({ at }: { at: Standing }) => <span className={at === "again" ? "tag-overdue" : at === "pay" || at === "paid" ? "tag inv-ok" : "tag"}>{STANDING_LABEL[at]}</span>;

function Row({ i, d, open, onOpen, onDone }: { i: Invoice; d: InvoiceDesk; open: boolean; onOpen: () => void; onDone: Done }) {
  const at = standing(i), flags = flagsOf(i), wrong = flags.filter(isStop).length, looks = flags.length - wrong;
  return (
    <li id={invoiceAnchor(i.id)} className={open ? "inv-open" : undefined}>
      <span className="inv-main">
        <strong>{i.number}, {i.vendor}</strong>
        <span className="row-meta">{[i.cohort, `Dated ${shortDate(i.issued)}`, money(i.total)].join(" · ")}</span>
        {isOpen(i) && at !== "pay" && <span className="row-meta">{wrong ? `${wrong} ${wrong === 1 ? "thing" : "things"} to fix` : looks ? `Nothing to fix, ${looks} to look at` : "Nothing to fix"}</span>}
      </span>
      <StandingTag at={at} />
      <button type="button" className="btn-line" aria-expanded={open} onClick={onOpen}>{open ? "Close" : "Open"}<span className="sr-only"> invoice {i.number}</span></button>
      {open && <One key={i.changedOn} i={i} d={d} at={at} onDone={onDone} />}
    </li>
  );
}

function One({ i, d, at, onDone }: { i: Invoice; d: InvoiceDesk; at: Standing; onDone: Done }) {
  const [doing, setDoing] = useState<"change" | "reopen" | "remove" | null>(null), track = useMyTrack();
  const stops = flagsOf(i).some(isStop), typedOnly = i.history.every((h) => h.step === "added" || h.step === "changed"), shut = () => setDoing(null);
  const run = (go: () => Promise<InvoiceDesk>, words: string) => () => go().then((x) => onDone(x, words));
  if (doing === "change") return <div className="inv-one"><InvoiceForm desk={d} was={i} onClose={shut} onSaved={(x) => onDone(x, "Changed. It has to be checked again.")} /></div>;
  return (
    <div className="inv-one">
      {i.outcome && i.checkedOn && <p className="inv-said"><b>{at === "hold" ? "On hold" : at === "returned" ? "Sent back" : "Found to agree"}</b> by {i.checkedBy} on {shortDate(i.checkedOn)}{i.checkedNote && `: ${i.checkedNote}`}</p>}
      {at === "again" && <p className="notice-plain">It agreed when it was checked. Since then a class record or a rate was corrected, and now something doesn&rsquo;t. Check it again before anyone pays it.</p>}
      <Lines i={i} />
      {i.flags.length > 0 && <ul className="inv-whole">{i.flags.map((f) => <li key={f}><Found stop={isStop(f)}>{wholeText(i, f)}</Found></li>)}</ul>}
      {i.cohortId && offered(track, "resiliency") && <p><a className="go" href={recordsHref(i.cohortId)} onClick={onLink}>Open the class records</a></p>}

      {(at === "check" || at === "hold") && <CheckForm i={i} signer={d.signer} stops={stops} onDone={onDone} />}
      {at === "pay" && (
        <div className="inv-do">
          <h3>Was it paid?</h3>
          <p className="hint">Nothing is paid from here. Once someone has paid it, record the day.</p>
          <OpForm fields={[{ name: "day", label: "Day it was paid", kind: "date", required: true }]} initial={{ day: d.today }} submit="Record it" red inline text={invoiceErrorText} run={(b) => invoicesApi.paid(i, String(b.day))} onDone={(x) => onDone(x, "Recorded as paid.")} />
        </div>
      )}
      {doing === "reopen" && <ReopenForm i={i} signer={d.signer} onDone={onDone} onClose={shut} />}
      {doing === "remove" && (
        <div className="inv-sure" role="group" aria-label={`Take invoice ${i.number} off the list`}>
          <p>Take it off the list? What was typed goes with it.</p>
          <Press stop run={run(() => invoicesApi.remove(i), "The invoice is off the list.")}>Take it off</Press>
          <button type="button" className="btn-line" onClick={shut}>Keep it</button>
        </div>
      )}
      {doing === null && (
        <p className="form-actions">
          {(at === "check" || at === "hold") && <button type="button" className="link-btn" onClick={() => setDoing("change")}>Change what was typed</button>}
          {typedOnly && <button type="button" className="link-btn" onClick={() => setDoing("remove")}>Take it off the list</button>}
          {(at === "pay" || at === "again") && <button type="button" className="link-btn" onClick={() => setDoing("reopen")}>Check it again</button>}
          {at === "returned" && <button type="button" className="link-btn" onClick={() => setDoing("reopen")}>It shouldn&rsquo;t have gone back</button>}
          {at === "paid" && <Press run={run(() => invoicesApi.paid(i, null), "That payment is off the record.")}>Payment recorded by mistake</Press>}
        </p>
      )}
      <History steps={i.history} />
    </div>
  );
}

/** A button that runs one thing, and says so when it was refused. */
function Press({ stop, run, children }: { stop?: boolean; run: () => Promise<void>; children: ReactNode }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button type="button" className={stop ? "btn-stop" : "link-btn"} disabled={busy} onClick={() => { setBusy(true); setErr(null); run().catch((e: unknown) => { setErr(invoiceErrorText(e)); setBusy(false); }); }}>{children}</button>
      {err && <span className="error" role="alert">{err}</span>}
    </>
  );
}

const Found = ({ stop, children }: { stop: boolean; children: ReactNode }) => <span className="inv-found"><span className="tag">{stop ? "To fix" : "Look"}</span> <span>{children}</span></span>;

function Lines({ i }: { i: Invoice }) {
  return (
    <table className="dtable inv-lines">
      <caption className="sr-only">The lines of invoice {i.number}, and what was found</caption>
      <thead><tr><th scope="col">Class</th><th scope="col">Day on the invoice</th><th scope="col">Units and rate</th><th scope="col">Amount</th><th scope="col">What was found</th></tr></thead>
      <tbody>
        {i.lines.map((l, n) => (
          <tr key={n}>
            <th scope="row" data-label="Class">{nightName(l)}{l.sessionId && <span className="row-meta">{l.sessionId}</span>}</th>
            <td data-label="Day on the invoice">{shortDate(l.day)}</td>
            <td data-label="Units and rate">{l.units} at {money(l.rate)}</td>
            <td data-label="Amount">{money(l.amount)}</td>
            <td data-label="What was found">{l.flags.length === 0 ? <span className="tag inv-ok">Agrees</span> : l.flags.map((f) => <Found key={f} stop={isStop(f)}>{lineText(l, f, i.number)}</Found>)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr><th scope="row" colSpan={3}>Total on the invoice</th><td colSpan={2} data-label="Total on the invoice">{money(i.total)}</td></tr></tfoot>
    </table>
  );
}

// ── the check ────────────────────────────────────────────────────────────────

/** A note and a typed name, with the first thing missing said in words. */
function useSigned(signer: string | null) {
  const id = useId(), [name, setName] = useState(signer ?? ""), [note, setNote] = useState(""), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const send = async (needsNote: boolean, run: (name: string, note: string | null) => Promise<void>) => {
    if (needsNote && !note.trim()) return setErr("Say why in the note.");
    if (!/\p{L}.*\p{L}/u.test(name)) return setErr("Type your own first and last name.");
    if (hasLongNumber(note)) return setErr("Take the long number out. Never type a bank account, a card or a tax number here.");
    setErr(null);
    setBusy(true);
    try { await run(name.trim(), note.trim() || null); } catch (x) { setErr(invoiceErrorText(x)); setBusy(false); }
  };
  const fields = (label: string, needed: boolean) => (
    <>
      <div className="field"><label htmlFor={`${id}-t`}>{label}{!needed && <span className="opt"> (optional)</span>}</label><textarea id={`${id}-t`} rows={2} maxLength={MAX.words} value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="field"><label htmlFor={`${id}-n`}>Your first and last name</label><input id={`${id}-n`} type="text" autoComplete="name" maxLength={MAX.name} value={name} onChange={(e) => setName(e.target.value)} /></div>
      {err && <p className="error" role="alert">{err}</p>}
    </>
  );
  return { fields, send, busy, setErr };
}

const PICKS: { key: Outcome; label: string; button: string; note: string; said: string }[] = [
  { key: "agrees", label: "Everything agrees", button: "Say that it agrees", note: "Note", said: "Found to agree. Whoever approves payments decides on paying it, outside the app." },
  { key: "hold", label: "Put it on hold", button: "Put it on hold", note: "What it is waiting for", said: "On hold. It stays on this list." },
  { key: "returned", label: "Send it back to the instructor", button: "Mark it sent back", note: "What has to be corrected", said: "Marked as sent back. Tell the instructor yourself: the app sends nothing." },
];

function CheckForm({ i, signer, stops, onDone }: { i: Invoice; signer: string | null; stops: boolean; onDone: Done }) {
  const id = useId(), s = useSigned(signer), can = !stops && !i.mine, picks = PICKS.filter((p) => p.key !== "agrees" || can), [pick, setPick] = useState<Outcome | null>(null), p = PICKS.find((x) => x.key === pick);
  const look = flagsOf(i).length > 0, needed = p ? p.key !== "agrees" || look : false;
  const go = (e: FormEvent) => {
    e.preventDefault();
    if (!p) return s.setErr("Pick what you found.");
    void s.send(needed, async (name, note) => onDone(await invoicesApi.check(i, p.key, name, note), p.said));
  };
  return (
    <form className="stack inv-do" onSubmit={go} onChange={() => s.setErr(null)} noValidate>
      <fieldset className="field">
        <legend>What did you find?</legend>
        {!can && <p className="hint">{stops ? "It can be found to agree once everything marked “To fix” is right." : "You filed or changed the record of a class on it, so someone else says whether it agrees."}</p>}
        <div className="radios">{picks.map((x) => <label key={x.key}><input type="radio" name={id} checked={pick === x.key} onChange={() => setPick(x.key)} /><span>{x.label}</span></label>)}</div>
      </fieldset>
      {p?.key === "agrees" && look && <p className="hint">Something here is marked &ldquo;Look&rdquo;. Say in the note why it is right.</p>}
      {p?.key === "returned" && <p className="hint">Nothing is sent from here. A sent back invoice is done with: add the corrected one as a new one, under the same number if it has it.</p>}
      {s.fields(p?.note ?? "Note", needed)}
      <p className="form-actions"><button type="submit" className="btn-red" disabled={s.busy}>{s.busy ? "Saving…" : p?.button ?? "Save"}</button></p>
    </form>
  );
}

function ReopenForm({ i, signer, onDone, onClose }: { i: Invoice; signer: string | null; onDone: Done; onClose: () => void }) {
  const s = useSigned(signer);
  const go = (e: FormEvent) => { e.preventDefault(); void s.send(true, async (name, note) => onDone(await invoicesApi.reopen(i, name, note ?? ""), "It is back under To check.")); };
  return (
    <form className="stack inv-do" onSubmit={go} onChange={() => s.setErr(null)} noValidate>
      {s.fields("Why is it being checked again?", true)}
      <p className="form-actions"><button type="submit" className="btn-red" disabled={s.busy}>{s.busy ? "Saving…" : "Check it again"}</button><button type="button" className="btn-line" onClick={onClose}>Cancel</button></p>
    </form>
  );
}

const STEP: Record<StepKind, string> = { added: "Added", changed: "Changed", agrees: "Found to agree", hold: "Put on hold", returned: "Sent back", reopened: "To be checked again", paid: "Recorded as paid", unpaid: "Payment taken off the record" };
function History({ steps }: { steps: InvoiceStep[] }) {
  return (
    <details className="inv-history">
      <summary>History ({steps.length})</summary>
      <ul className="rows">
        {steps.map((h, n) => (
          <li key={n}>
            <span className="inv-main">
              <strong>{STEP[h.step]}{h.step === "paid" && h.note ? ` on ${shortDate(h.note)}` : ""}</strong>
              {h.note && h.step !== "paid" && <span>{h.note}</span>}
              {h.changes.map((c, k) => <span key={k}>{changedLabel(c.what)}: <span className="sr-only">from </span><del>{c.was ?? "nothing"}</del> to {c.now ?? "nothing"}</span>)}
              <span className="row-meta">{[shortDate(h.on), h.name, h.by && h.by !== h.name && `signed in as ${h.by}`].filter(Boolean).join(" · ")}</span>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

// ── approved rates ───────────────────────────────────────────────────────────

function Rates({ d, onDone }: { d: InvoiceDesk; onDone: Done }) {
  const [form, setForm] = useState<string | null>(null), rates = [...d.rates].sort((a, b) => a.vendor.localeCompare(b.vendor) || b.starts.localeCompare(a.starts));
  const saved: Done = (x, words) => { setForm(null); onDone(x, words); };
  return (
    <Section id="inv-rates" title="Approved rates" count={rates.length} hint="What WCF agreed to pay an instructor for one class. Record a rate here after it was approved in writing: the app approves none.">
      {rates.length === 0 && <p className="empty">No rate yet. Until there is one, no invoice can be found to agree.</p>}
      {rates.length > 0 && (
        <table className="dtable">
          <caption className="sr-only">Approved rates</caption>
          <thead><tr><th scope="col">Instructor</th><th scope="col">One class</th><th scope="col">Counts from</th><th scope="col">Until</th><th scope="col">Where it was approved</th><th scope="col"><span className="sr-only">Change it</span></th></tr></thead>
          <tbody>
            {rates.map((r) => (
              <tr key={r.id}>
                <th scope="row" data-label="Instructor">{r.vendor}</th>
                <td data-label="One class">{money(r.rate)}</td>
                <td data-label="Counts from">{shortDate(r.starts)}</td>
                <td data-label="Until">{r.ends ? shortDate(r.ends) : "Further notice"}</td>
                <td data-label="Where it was approved">{r.source}</td>
                <td><button type="button" className="link-btn" aria-expanded={form === r.id} onClick={() => setForm(form === r.id ? null : r.id)}>Change<span className="sr-only"> the rate of {r.vendor} from {shortDate(r.starts)}</span></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rates.map((r) => form === r.id && <RateChange key={r.id} r={r} onDone={saved} onClose={() => setForm(null)} />)}
      {form === "new" ? (
        <div className="inv-do">
          <h3>Add an approved rate</h3>
          <OpForm fields={[
            { name: "vendor", label: "Instructor", kind: "text", max: MAX.vendor, required: true, hint: "Spelled as on their invoices here." },
            { name: "rate", label: "Rate for one class", kind: "number", min: 0.01, max: MAX.money, step: 0.01, required: true },
            { name: "starts", label: "First day it counts", kind: "date", required: true },
            { name: "ends", label: "Last day it counts", kind: "date", hint: "Leave empty if no end was agreed." },
            { name: "source", label: "Where it was approved", kind: "text", max: MAX.words, required: true, hint: "Which agreement or message, who approved it, and when." },
          ]} submit="Add this rate" red text={invoiceErrorText} run={(b) => invoicesApi.addRate(b as unknown as RateSave)} onDone={(x) => saved(x, "The rate is added.")} />
          <p className="form-actions"><button type="button" className="link-btn" onClick={() => setForm(null)}>Cancel</button></p>
        </div>
      ) : <p className="form-actions"><button type="button" className="btn-line" onClick={() => setForm("new")}>Add an approved rate</button></p>}
    </Section>
  );
}

function RateChange({ r, onDone, onClose }: { r: ClassRate; onDone: Done; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <div className="inv-do">
      <h3>{r.vendor}, {money(r.rate)} from {shortDate(r.starts)}</h3>
      <p className="hint">{r.addedBy && r.addedOn && `Added by ${r.addedBy} on ${shortDate(r.addedOn)}. `}A new rate is a new line: give this one its last day, then add the new one.</p>
      <OpForm fields={[{ name: "ends", label: "Last day it counts", kind: "date" }]} initial={{ ends: r.ends }} submit="Save the last day" red inline text={invoiceErrorText} run={(b) => invoicesApi.endRate(r, (b.ends as string | null) ?? null)} onDone={(x) => onDone(x, "Saved.")} />
      {sure ? (
        <div className="inv-sure" role="group" aria-label="Take this rate off the list">
          <p>Take it off only if it was never right. Invoices checked against it will no longer agree.</p>
          <Press stop run={() => invoicesApi.removeRate(r).then((x) => onDone(x, "The rate is off the list."))}>Take it off</Press>
          <button type="button" className="btn-line" onClick={() => setSure(false)}>Keep it</button>
        </div>
      ) : <p className="form-actions"><button type="button" className="link-btn" onClick={onClose}>Cancel</button><button type="button" className="link-btn" onClick={() => setSure(true)}>It was never right</button></p>}
    </div>
  );
}
