import { useEffect, useId, useRef, useState } from "react";
import { ApiError, api, timeErrorText } from "../lib/api";
import { dueDate, timeOfDay, todayEt } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import {
  FUNCTIONS, FUNCTION_HINT, MAX_HOURLY, PROGRAM_LABEL, SPENDING_MONTHS, addDays, dollars, hours, monthlyPace, shares, shownMonths, total,
  type Fn, type RateRow, type Spending, type SpendingMonths,
} from "../lib/time";
import { Section } from "../components/Section";

const monthName = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", month: "short", year: "numeric" });

/**
 * Finances, Spending: what staff time costs WCF. Super admins for spending only (Salesforce decides, through the WCF
 * Spending Admin permission set). Bills and purchases are in QuickBooks, which isn't connected: nothing stands in for them.
 */
export function SpendingView({ months }: { months: SpendingMonths }) {
  const { data: d, err, forbidden, reload } = useSpending(months);
  return (
    <>
      {!forbidden && (
        <div className="fin-pick chips" role="group" aria-label="How far back">
          {SPENDING_MONTHS.map((m) => (
            <button key={m} type="button" className="chip" aria-pressed={months === m} onClick={() => navigate(`/finance/spending?months=${m}`)}>Last {m} months</button>
          ))}
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && <Report d={d} onRates={reload} />}
    </>
  );
}

/**
 * Like useData, but a refusal says plainly that this page is for super admins, and a refresh (after an hourly cost is
 * set) keeps the report on screen until the new one arrives. A different period starts from "Loading…".
 */
function useSpending(months: SpendingMonths) {
  const [data, setData] = useState<Spending | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [n, setN] = useState(0);
  const shown = useRef<SpendingMonths | null>(null);
  useEffect(() => {
    let live = true;
    if (shown.current !== months) setData(null);
    shown.current = months;
    setErr(null);
    api.spending(months)
      .then((x) => { if (live) { setData(x); setForbidden(false); } })
      .catch((e) => { if (live) { setErr(timeErrorText(e)); setForbidden(e instanceof ApiError && e.code === "forbidden"); } });
    return () => { live = false; };
  }, [months, n]);
  return { data, err, forbidden, reload: () => setN((x) => x + 1) };
}

function Report({ d, onRates }: { d: Spending; onRates: () => void }) {
  const all = total(d.months);
  const pace = monthlyPace(d.months, d.from, d.to);
  const share = shares(d.months);
  const byFn = (f: Fn) => total(d.months.filter((r) => r.fn === f));
  const missing = d.people.filter((p) => p.uncostedMinutes > 0);
  const months = shownMonths(d.months, d.from, d.to).reverse();
  return (
    <>
      {d.truncated && <p className="notice-plain" role="status">There is more time in this period than Salesforce sends at once, so these totals are short. Pick a shorter period.</p>}
      <section aria-labelledby="sp-sum">
        <h2 id="sp-sum" className="sr-only">Summary</h2>
        <dl className="facts sp-facts">
          <div><dt>Staff hours</dt><dd>{hours(all.minutes)}</dd></div>
          <div><dt>Staff cost</dt><dd>{dollars(all.cost)}</dd></div>
          <div><dt>Hours with no hourly cost</dt><dd>{hours(all.uncostedMinutes)}</dd></div>
          <div><dt>Monthly pace</dt><dd>{pace === null ? "Not yet" : dollars(pace.perMonth)}</dd></div>
        </dl>
        <p className="hint">
          Staff time and what it costs, from everyone&rsquo;s My time, since the start of {monthName(d.from.slice(0, 7))}. Updated {timeOfDay(d.asOf)}.{" "}
          <button type="button" className="link-btn" onClick={onRates}>Refresh</button>{" "}
          {pace === null
            ? "The monthly pace shows once a whole month of time has been logged."
            : <>Monthly pace = the average of {pace.months === 1 ? "the last whole month" : `the last ${pace.months === 2 ? "two" : "three"} whole months`} of logged time. At that pace, staff time costs about {dollars(pace.perMonth * 6)} over the next 6 months, {dollars(pace.perMonth * 12)} over 12 and {dollars(pace.perMonth * 18)} over 18.</>}
        </p>
        {missing.length > 0 && (
          <p className="notice-plain">
            {missing.length === 1 ? "1 person has" : `${missing.length} people have`} time with no hourly cost on file, so it isn&rsquo;t in the cost: {missing.map((p) => p.name).join(", ")}. Set it under Hourly costs below.
          </p>
        )}
      </section>

      <Section id="sp-other" title="Bills and purchases">
        <p className="empty">
          Not connected yet. WCF&rsquo;s bills and purchases are in QuickBooks, and Salesforce holds none, so nothing on this page counts them. Staff time below is
          what people logged, not what payroll paid.
        </p>
      </Section>

      <Section id="sp-fn" title="Where the cost goes" hint="The three groups Form 990 splits a charity's costs into. Activities fall into them on their own; the program decides for staff training and other.">
        <table className="dtable">
          <thead><tr><th scope="col">Group</th><th scope="col">Hours</th><th scope="col">Cost</th><th scope="col">Share of cost</th></tr></thead>
          <tbody>
            {FUNCTIONS.map((f) => {
              const t = byFn(f);
              return (
                <tr key={f}>
                  <th scope="row" data-label="Group">{f}<span className="muted small"> · {FUNCTION_HINT[f]}</span></th>
                  <td data-label="Hours">{hours(t.minutes)}</td>
                  <td data-label="Cost">{dollars(t.cost)}</td>
                  <td data-label="Share of cost">{all.cost > 0 ? `${share[f]}%` : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>

      <Section id="sp-month" title="By month" hint="Newest first, from the first month with logged time. The current month is so far.">
        {months.length === 0 ? <p className="empty">No time logged in this period.</p> : (
          <table className="dtable">
            <thead>
              <tr><th scope="col">Month</th><th scope="col">Hours</th><th scope="col">Program services</th><th scope="col">Management and general</th><th scope="col">Fundraising</th><th scope="col">Total cost</th></tr>
            </thead>
            <tbody>
              {months.map((m) => {
                const rows = d.months.filter((r) => r.month === m);
                const t = total(rows);
                const c = (f: Fn) => dollars(total(rows.filter((r) => r.fn === f)).cost);
                return (
                  <tr key={m}>
                    <th scope="row" data-label="Month">{monthName(m)}</th>
                    <td data-label="Hours">{hours(t.minutes)}</td>
                    <td data-label="Program services">{c("Program services")}</td>
                    <td data-label="Management and general">{c("Management and general")}</td>
                    <td data-label="Fundraising">{c("Fundraising")}</td>
                    <td data-label="Total cost"><strong>{dollars(t.cost)}</strong></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Section>

      <Section id="sp-act" title="By activity and program" count={d.groups.length}>
        {d.groups.length === 0 ? <p className="empty">No time logged in this period.</p> : (
          <table className="dtable">
            <thead><tr><th scope="col">Activity</th><th scope="col">Program</th><th scope="col">Group</th><th scope="col">Hours</th><th scope="col">Cost</th></tr></thead>
            <tbody>
              {[...d.groups].sort((a, b) => b.cost - a.cost || b.minutes - a.minutes).map((g) => (
                <tr key={`${g.activity}|${g.program}`}>
                  <th scope="row" data-label="Activity">{g.activity}</th>
                  <td data-label="Program">{PROGRAM_LABEL[g.program]}</td>
                  <td data-label="Group">{g.fn}</td>
                  <td data-label="Hours">{hours(g.minutes)}</td>
                  <td data-label="Cost">{dollars(g.cost)}{g.uncostedMinutes > 0 && <span className="muted small"> + {hours(g.uncostedMinutes)} h with no cost</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section id="sp-people" title="By person" count={d.people.length}>
        {d.people.length === 0 ? <p className="empty">No time logged in this period.</p> : (
          <table className="dtable">
            <thead><tr><th scope="col">Staff member</th><th scope="col">Hours</th><th scope="col">Cost</th><th scope="col">Hours with no cost</th></tr></thead>
            <tbody>
              {[...d.people].sort((a, b) => b.minutes - a.minutes).map((p) => (
                <tr key={p.userId}>
                  <th scope="row" data-label="Staff member">{p.name}</th>
                  <td data-label="Hours">{hours(p.minutes)}</td>
                  <td data-label="Cost">{dollars(p.cost)}</td>
                  <td data-label="Hours with no cost">{p.uncostedMinutes > 0 ? hours(p.uncostedMinutes) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section id="sp-rates" title="Hourly costs" count={d.rates.length}
        hint="What one hour of each person's time costs WCF: pay plus employer taxes and benefits. Only super admins see these. A new cost applies from its start day; time before that keeps the old one.">
        {d.rates.length === 0 ? <p className="empty">No staff with app access yet.</p> : (
          <ul className="sent">
            {d.rates.map((r) => <RateItem key={r.userId} r={r} onChange={onRates} />)}
          </ul>
        )}
      </Section>

      <p className="hint"><a href="/time" onClick={onLink}>Log your own time</a></p>
    </>
  );
}

function RateItem({ r, onChange }: { r: RateRow; onChange: () => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [from, setFrom] = useState(todayEt());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const msgRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (msg) msgRef.current?.focus(); }, [msg]);

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await work() });
      onChange();
    } catch (e) {
      setMsg({ ok: false, text: timeErrorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(amount.replace(/[$,\s]/g, ""));
    if (!/^\$?\s*\d{1,4}(,\d{3})*(\.\d{1,2})?$/.test(amount.trim()) || !Number.isFinite(n) || n > MAX_HOURLY) {
      setMsg({ ok: false, text: "Enter an hourly cost from $0 to $1,000, in dollars and cents." });
      return;
    }
    void run(async () => {
      await api.setRate(r.userId, n, from);
      setAmount("");
      setOpen(false);
      return `Saved: ${dollars(n)} an hour for ${r.name} from ${dueDate(from)}.`;
    });
  };

  return (
    <li>
      <p className="sent-head"><strong>{r.name}</strong> · {r.current === null ? <span className="tag tag-miss">No hourly cost</span> : <>{dollars(r.current)} an hour</>}</p>
      {r.history.length > 0 && (
        <details>
          <summary>Past and future costs ({r.history.length})</summary>
          <ul className="log">
            {r.history.map((h) => (
              <li key={h.id}>
                {dollars(h.hourlyCost)} an hour from {dueDate(h.from)}{" "}
                <button type="button" className="link-btn" disabled={busy} onClick={() => void run(async () => { await api.deleteRate(h.id); return `Removed the ${dollars(h.hourlyCost)} cost from ${dueDate(h.from)}.`; })}>
                  Remove<span className="sr-only"> {dollars(h.hourlyCost)} from {dueDate(h.from)} for {r.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {!open && (
        <div className="row-actions">
          <button type="button" className="btn-line" aria-expanded={false} onClick={() => setOpen(true)}>
            {r.current === null ? "Set hourly cost" : "Change hourly cost"}<span className="sr-only"> for {r.name}</span>
          </button>
        </div>
      )}
      {open && (
        <form className="inline-form rate-form" onSubmit={save} aria-label={`Hourly cost for ${r.name}`}>
          <label htmlFor={`${id}-a`}>Dollars an hour</label>
          <input id={`${id}-a`} inputMode="decimal" autoComplete="off" required maxLength={9} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <label htmlFor={`${id}-f`}>Starting</label>
          <input id={`${id}-f`} type="date" required min="2020-01-01" max={addDays(todayEt(), 366)} value={from} onChange={(e) => setFrom(e.target.value)} />
          <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
          <button type="button" className="link-btn" onClick={() => setOpen(false)}>Cancel</button>
        </form>
      )}
      {msg && <p ref={msgRef} tabIndex={-1} className={msg.ok ? "ok" : "error"} role="status">{msg.text}</p>}
    </li>
  );
}
