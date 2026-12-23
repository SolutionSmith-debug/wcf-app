import { useMemo, useState } from "react";
import { accounts, againstLastYear, bookMonths, finishedThrough, inMonth, type Account, type Books, type BooksAnswer } from "../lib/books";
import { booksApi, booksErrorText } from "../lib/books-api";
import { change, money, monthLabel, plural } from "../lib/development-api";
import { sum, type Period } from "../lib/finance";
import { timeOfDay } from "../lib/format";
import { onLink, restate } from "../lib/router";
import { useData } from "../lib/useData";
import { Section } from "../components/Section";
import { YearSoFar } from "../components/YearSoFar";
import { LineChart, domainFor } from "../components/charts/LineChart";
import { PartMark, StackedColumns, type Part } from "../components/charts/StackedColumns";
import { AsTable, Slab } from "../components/charts/parts";

/** What Intuit's page sent us back with. */
const SAID: Record<string, { ok: boolean; text: string } | undefined> = {
  connected: { ok: true, text: "QuickBooks is connected." },
  cancelled: { ok: false, text: "QuickBooks wasn't connected: the request was turned down on Intuit's page." },
  expired: { ok: false, text: "That took too long, so QuickBooks wasn't connected. Try again." },
  failed: { ok: false, text: "QuickBooks wasn't connected. Try again, signed in to Intuit as someone who manages WCF's QuickBooks." },
};

/** Finances, Spending: what QuickBooks says was spent. Super admins for spending only. Totals by account, never one payment. */
export function BooksView({ period, picked }: { period: Period; picked: string | null }) {
  const { data: a, err, reload } = useData<BooksAnswer>(booksApi.read, "books", { keep: true, text: booksErrorText });
  const [said, setSaid] = useState(() => SAID[new URLSearchParams(location.search).get("quickbooks") ?? ""]);
  const again = () => { setSaid(undefined); reload(); };
  return (
    <>
      {said && <p className={said.ok ? "notice-plain" : "error"} role="status">{said.text}</p>}
      {err && <p className="error" role="alert">{err}</p>}
      {!a && !err && <p className="empty">Loading…</p>}
      {a && !err && (a.state === "ok"
        ? <><Display d={a.books} period={period} picked={picked} /><Connection company={a.books.company} asOf={a.books.asOf} onChange={again} /></>
        : <NoFigures a={a} onRetry={again} />)}
    </>
  );
}

function NoFigures({ a, onRetry }: { a: Exclude<BooksAnswer, { state: "ok" }>; onRetry: () => void }) {
  return (
    <Section id="bk-none" title="Bills and purchases">
      {a.state === "off" && <p className="empty">Not connected yet. WCF&rsquo;s spending is in QuickBooks, and this app hasn&rsquo;t been given its QuickBooks keys. Until then, no spending is shown.</p>}
      {a.state === "ready" && <><p>WCF&rsquo;s spending is in QuickBooks, and it isn&rsquo;t connected yet. Connecting opens Intuit&rsquo;s own page. Sign in there and pick WCF&rsquo;s company.</p><Rule /><Connect label="Connect QuickBooks" /></>}
      {a.state === "lapsed" && <><p>QuickBooks no longer accepts this app&rsquo;s connection to {a.company}, so there is nothing to show. Connect it again to bring the figures back.</p><Rule /><Connect label="Connect QuickBooks again" /></>}
      {a.state === "down" && <><p className="error" role="alert">QuickBooks didn&rsquo;t answer, so there is no spending to show right now.</p><div className="row-actions"><button type="button" className="btn-line" onClick={onRetry}>Try again</button></div></>}
    </Section>
  );
}

const Rule = () => <p className="hint">This page only reads the Profit and Loss report, and nothing it reads is saved. The Stripe to QuickBooks page shares the connection to add entries, for now to a practice company only.</p>;

function Connect({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try { location.assign((await booksApi.connect()).url); } catch (e) { setErr(booksErrorText(e)); setBusy(false); }
  };
  return (
    <>
      <div className="row-actions"><button type="button" className="btn-red" disabled={busy} onClick={() => void go()}>{busy ? "Opening Intuit…" : label}</button></div>
      {err && <p className="error" role="alert">{err}</p>}
    </>
  );
}

function Connection({ company, asOf, onChange }: { company: string; asOf: string; onChange: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const end = async () => {
    setBusy(true);
    setErr(null);
    try { await booksApi.disconnect(); onChange(); } catch (e) { setErr(booksErrorText(e)); setBusy(false); }
  };
  return (
    <Section id="bk-link" title="QuickBooks connection">
      <p>Connected to <b>{company}</b>. Read {timeOfDay(asOf)}.</p>
      <Rule />
      <div className="row-actions">
        {asking
          ? <><button type="button" className="btn-red" disabled={busy} onClick={() => void end()}>Yes, disconnect QuickBooks</button> <button type="button" className="btn-line" disabled={busy} onClick={() => setAsking(false)}>Keep it</button></>
          : <button type="button" className="btn-line" onClick={() => setAsking(true)}>Disconnect</button>}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
    </Section>
  );
}

const REST = "everything else";
/** The three biggest accounts have their own gray; the rest share the lightest. Money nobody has sorted is striped. */
const toneOf = (all: Account[], a: Account): Part["tone"] => (a.unsorted ? "open" : ([1, 2, 3] as const)[all.indexOf(a)] ?? 4);
const LISTED = 7;

function Display({ d, period, picked: asked }: { d: Books; period: Period; picked: string | null }) {
  const thisYear = Number(d.today.slice(0, 4)), lastYear = thisYear - 1, thisMonth = d.today.slice(0, 7);
  const hasLastYear = d.spent.some((r) => r.month < `${thisYear}`);
  const periods: { key: Period; label: string }[] = [
    { key: "12m", label: "Last 12 months" }, { key: String(thisYear), label: `${thisYear} so far` }, ...(hasLastYear ? [{ key: String(lastYear), label: String(lastYear) }] : []),
  ];
  const now = periods.find((p) => p.key === period) ?? periods[0];
  const months = useMemo(() => bookMonths(d, now.key), [d, now.key]);
  const all = useMemo(() => accounts(d.spent, months), [d.spent, months]);
  const picked = all.find((a) => a.name === asked) ?? null;
  const total = sum(all.map((a) => a.amount)), unsorted = sum(all.filter((a) => a.unsorted).map((a) => a.amount));
  const cameIn = sum(months.map((m) => inMonth(d.income, m)));

  // The chart: the three biggest, the one picked if it isn't among them, the rest together, and what isn't sorted.
  const own = all.filter((a) => toneOf(all, a) !== 4 || a === picked);
  const rest = all.filter((a) => !own.includes(a));
  const parts: Part[] = [
    ...own.filter((a) => !a.unsorted).map((a) => ({ key: a.name, name: a.name, tone: toneOf(all, a) })),
    ...(rest.length ? [{ key: REST, name: "Everything else", tone: 4 as const }] : []),
    ...own.filter((a) => a.unsorted).map((a) => ({ key: a.name, name: a.name, tone: "open" as const })),
  ];
  const cell = (part: string, m: string) => sum(d.spent.filter((r) => r.month === m && (part === REST ? rest.some((a) => a.name === r.name) : r.name === part)).map((r) => r.amount));
  const inPicked = (m: string) => (picked ? cell(picked.name, m) : inMonth(d.spent, m));
  const best = months.reduce((a, m) => (inPicked(m) > inPicked(a) ? m : a), months[0]);
  const share = (n: number) => (total > 0 ? `${Math.round((n / total) * 100)}%` : "0%");
  const go = (next: { period?: Period; account?: string | null }) => {
    const p = next.period ?? now.key, a = next.account === undefined ? picked?.name ?? null : next.account;
    const q = [p !== "12m" && `period=${p}`, a && `account=${encodeURIComponent(a)}`].filter(Boolean).join("&");
    restate(`/finance/spending${q ? `?${q}` : ""}`);
  };

  const ytd = sum(d.spent.filter((r) => r.month >= `${thisYear}`).map((r) => r.amount));
  const against = againstLastYear(d), vs = against && change(against.now, against.before);
  const span = against ? `January${against.through.endsWith("-01") ? "" : ` to ${monthLabel(against.through, true).split(" ")[0]}`}` : "";
  // Months that are over but look unfinished. The current month is never finished, so it goes without saying here.
  const done = finishedThrough(d), low = months.filter((m) => done && m > done && m < thisMonth).map((m) => monthLabel(m, true));
  const places = months.map((m) => ({ key: m, long: monthLabel(m, true), short: monthLabel(m).slice(0, 3), tiny: monthLabel(m).slice(0, 1) }));
  const spentIn = months.map((m) => inMonth(d.spent, m)), gotIn = months.map((m) => inMonth(d.income, m));
  const ahead = months.filter((_, i) => gotIn[i] > spentIn[i]).length;
  const back = d.spent.some((r) => months.includes(r.month) && r.amount < 0);
  const row = (a: Account) => (
    <li key={a.name}>
      <button type="button" aria-pressed={a === picked} onClick={() => go({ account: a === picked ? null : a.name })}>
        <PartMark tone={toneOf(all, a)} picked={a === picked} />
        <span className="fin-name">{a.name}</span>
        <b>{money(a.amount)}</b>
        <span className="fin-share">{share(a.amount)}</span>
      </button>
    </li>
  );

  return (
    <>
      <div className="fin-pick chips" role="group" aria-label="Which period">
        {periods.map((p) => <button key={p.key} type="button" className="chip" aria-pressed={p.key === now.key} onClick={() => go({ period: p.key })}>{p.label}</button>)}
      </div>
      {!d.addsUp && <p className="notice-plain" role="status">These figures don&rsquo;t add up to QuickBooks&rsquo; own total, so part of the report wasn&rsquo;t read. Use the Profit and Loss report in QuickBooks until this is fixed.</p>}
      {low.length > 0 && <p className="notice-plain" role="status">{low.join(" and ")} {low.length === 1 ? "looks" : "look"} low next to the months before, so {low.length === 1 ? "it" : "they"} may not be finished in QuickBooks yet. The real totals are probably higher.</p>}
      {all.length === 0 ? <p className="empty">QuickBooks has no spending in this period.</p> : (
        <>
          <Slab label="In short" figure={money(total)} text={now.key === "12m" ? "spent in the last 12 months" : now.key === String(thisYear) ? `spent in ${thisYear} so far` : `spent in ${now.key}`}
            facts={[
              { figure: money(all[0].amount), text: <>on {all[0].name}, {share(all[0].amount)} of it</> },
              { figure: money(Math.abs(sum([cameIn, -total]))), text: cameIn >= total ? "more came in than went out, by the books" : "more went out than came in, by the books" },
              against && vs ? { figure: vs, text: <>{span}, against the same months last year ({money(against.now)}, was {money(against.before)})</> }
                : { figure: money(ytd), text: <>this year so far. Nothing for {lastYear} to compare with</> },
            ]} />

          <Section id="bk-where" title="Where it went" hint="Accounts as they are named in QuickBooks, biggest first. Pick one to follow it on its own.">
            <div className="fin-split">
              <div>
                <ul className="fin-parts">{all.slice(0, LISTED).map(row)}</ul>
                {all.length > LISTED && (
                  <details className="bk-more" open={!!picked && all.indexOf(picked) >= LISTED ? true : undefined}>
                    <summary>{plural(all.length - LISTED, "smaller account")}, {money(sum(all.slice(LISTED).map((a) => a.amount)))}</summary>
                    <ul className="fin-parts">{all.slice(LISTED).map(row)}</ul>
                  </details>
                )}
              </div>
              <div>
                <p className="fin-read" aria-live="polite">
                  <b>{picked ? picked.name : "Everything"}: {money(picked ? picked.amount : total)}.</b> Most in {monthLabel(best, true)}, {money(inPicked(best))}.
                </p>
                <StackedColumns places={places} parts={parts} value={(p, i) => Math.max(0, cell(p, months[i]))} format={money} picked={picked?.name ?? null}
                  summary={`Spending by month, ${now.label.toLowerCase()}, split by account. ${money(total)} in all, most in ${monthLabel(best, true)}.`} />
              </div>
            </div>
            {unsorted > 0 && (
              <p className="fin-wait"><i className="part p-open" aria-hidden="true" />{" "}
                <span><b>{money(unsorted)} isn&rsquo;t sorted yet.</b> It is in QuickBooks under an account that means nobody has said what it was for.</span></p>
            )}
            <AsTable caption={`Spending by month and account, ${now.label.toLowerCase()}`} head={["Month", ...parts.map((p) => p.name), "Total"]}
              rows={[...months].reverse().map((m) => ({ key: m, cells: [monthLabel(m, true), ...parts.map((p) => money(cell(p.key, m))), <b key="t">{money(inMonth(d.spent, m))}</b>] }))} />
          </Section>

          <YearSoFar id="bk-year" rows={d.spent} today={d.today} vs={vs && `${vs} for ${span} against the same months last year`} what="spending" from="QuickBooks" />

          <Section id="bk-both" title="In and out" hint="What the books say came in and went out each month. The line with dots is spending.">
            <p className="fin-read">More came in than went out in <b>{ahead} of {plural(months.length, "month")}</b>.</p>
            <ul className="line-key" aria-hidden="true"><li><i />Went out</li><li><i className="behind" />Came in</li></ul>
            <LineChart places={places} format={money} domain={domainFor([...spentIn, ...gotIn], { zero: true })}
              series={[{ key: "out", name: "Went out", look: "main", values: spentIn }, { key: "in", name: "Came in", look: "back", values: gotIn }]}
              summary={`Money in and out by month. More came in than went out in ${ahead} of ${months.length} months.`}
              tip={(i) => <><span className="tip-main">{money(spentIn[i])} out</span><span>{money(gotIn[i])} in</span></>} />
            <AsTable caption="Money in and out by month" head={["Month", "Came in", "Went out", "Left"]}
              rows={months.map((m, i) => ({ key: m, cells: [monthLabel(m, true), money(gotIn[i]), money(spentIn[i]), money(sum([gotIn[i], -spentIn[i]]))] })).reverse()} />
          </Section>
        </>
      )}

      <Section id="bk-notes" title="Reading these figures">
        <ul className="fin-notes">
          <li>These come from QuickBooks&rsquo; Profit and Loss report{d.basis === "cash" ? ", on a cash basis: money counts on the day it was paid" : d.basis === "accrual" ? ", on an accrual basis: a bill counts on its own date, paid or not" : ""}.</li>
          <li>The newest months are often unfinished. Spending shows here once it has been entered and sorted in QuickBooks, so {monthLabel(thisMonth, true)} may look low.</li>
          <li>QuickBooks isn&rsquo;t split by program, so nothing here says what a program costs.</li>
          <li>&ldquo;Came in&rdquo; is what QuickBooks holds. <a href="/finance" onClick={onLink}>Money received</a> counts from Salesforce and the website shop, so the two can differ.</li>
          <li><a href="/finance/staff-time" onClick={onLink}>Staff time</a> isn&rsquo;t added here. QuickBooks already counts what staff are paid.</li>
          {back && <li>An account with more money back than spent in a month shows no bar for that month. The table has the figure.</li>}
        </ul>
      </Section>
    </>
  );
}
