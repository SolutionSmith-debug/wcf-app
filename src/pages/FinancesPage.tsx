import "../styles/charts.css";
import "../styles/development.css";
import "../styles/finance.css";
import { useMemo } from "react";
import { change, count, devErrorText, money, monthLabel, plural, receivedApi } from "../lib/development-api";
import {
  LEFT_OUT, SOURCES, periodMonths, running, sum, totals, type LeftOut, type Period, type Received, type Source,
} from "../lib/finance";
import { onLink, restate } from "../lib/router";
import type { SpendingMonths } from "../lib/time";
import { useData } from "../lib/useData";
import { NotSorted } from "../components/Giving";
import { Section } from "../components/Section";
import { LineChart, domainFor } from "../components/charts/LineChart";
import { PartMark, StackedColumns, type Part } from "../components/charts/StackedColumns";
import { AsTable, Meters, Slab } from "../components/charts/parts";
import { SpendingView } from "./SpendingPage";

/** What the chart splits money into. The shop and application fees share a line, so there are never more than five. */
type PartKey = Exclude<Source, "shop" | "fees"> | "other";
const PARTS: (Part & { key: PartKey; sources: Source[] })[] = [
  { key: "gifts", name: "Gifts", tone: 1, sources: ["gifts"] },
  { key: "grants", name: "Grants", tone: 2, sources: ["grants"] },
  { key: "events", name: "Events", tone: 3, sources: ["events"] },
  { key: "other", name: "Shop and fees", tone: 4, sources: ["shop", "fees"] },
  { key: "unsorted", name: "Not sorted yet", tone: "open", sources: ["unsorted"] },
];
export const isPart = (x: string | null): x is PartKey => PARTS.some((p) => p.key === x);

const LEFT_TEXT: Record<LeftOut, (n: number, amount: number) => string> = {
  refunded: (n, a) => `${money(a)} given back on ${plural(n, "payment")}. It is already taken off the totals.`,
  disputed: (n, a) => `${plural(n, "payment")} the donor's bank is disputing, ${money(a)}. Counted again if WCF wins.`,
  unconfirmed: (n, a) => `${plural(n, "website gift")} Stripe hasn't confirmed, ${money(a)}. Counted once it does.`,
  not_paid: (n) => `${plural(n, "record")} marked won with no payment received.`,
  no_amount: (n) => `${plural(n, "record")} marked won with no amount filled in.`,
  goods: (n) => `${plural(n, "gift")} of goods or services. WCF doesn't put a price on these.`,
};

/** Finances: money received (Development or Spending role), and what it costs to run WCF (Spending role). Seth, Dec 23 2026. */
export function FinancesPage(props: { view: "received" | "spending"; period: Period; source: string | null; months: SpendingMonths }) {
  return (
    <>
      <div className="page-head">
        <h1>Finances</h1>
        <p className="fresh">{props.view === "received" ? "Money that came in, from Salesforce and the website shop." : "What it costs to run WCF. So far that is staff time only."}</p>
      </div>
      <nav className="chips" aria-label="Finances pages">
        <a href="/finance" onClick={onLink} className="chip chip-link" aria-current={props.view === "received" ? "page" : undefined}>Money received</a>
        <a href="/finance/spending" onClick={onLink} className="chip chip-link" aria-current={props.view === "spending" ? "page" : undefined}>Spending</a>
      </nav>
      {props.view === "received" ? <MoneyReceived period={props.period} source={props.source} /> : <SpendingView months={props.months} />}
    </>
  );
}

function MoneyReceived({ period, source }: { period: Period; source: string | null }) {
  const { data: d, err } = useData<Received>(receivedApi, "received", { keep: true, text: devErrorText });
  return (
    <>
      {err && <p className="error" role="alert">{err}</p>}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && !err && (d.rows.length ? <Display d={d} period={period} source={source} /> : <p className="empty">No money received is recorded since {monthLabel(d.from.slice(0, 7), true)}.</p>)}
    </>
  );
}

function Display({ d, period, source }: { d: Received; period: Period; source: string | null }) {
  const thisYear = Number(d.today.slice(0, 4)), lastYear = thisYear - 1;
  const hasLastYear = d.rows.some((r) => r.month < `${thisYear}`);
  const periods: { key: Period; label: string }[] = [
    { key: "12m", label: "Last 12 months" }, { key: String(thisYear), label: `${thisYear} so far` }, ...(hasLastYear ? [{ key: String(lastYear), label: String(lastYear) }] : []),
  ];
  const now = periods.find((p) => p.key === period) ?? periods[0];
  const months = useMemo(() => periodMonths(d.today, now.key), [d.today, now.key]);

  const bySource = totals(d.rows, months);
  const of = (sources: Source[]) => { const t = bySource.filter((x) => sources.includes(x.name)); return { amount: sum(t.map((x) => x.amount)), count: t.reduce((s, x) => s + x.count, 0) }; };
  const all = of([...SOURCES]);
  const parts = PARTS.map((p) => ({ ...p, ...of(p.sources) })).filter((p) => p.amount > 0);
  const picked = parts.find((p) => p.key === source) ?? null;
  const cells = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of d.rows) { const p = PARTS.find((x) => x.sources.includes(r.name))!, k = `${p.key}|${r.month}`; m.set(k, sum([m.get(k) ?? 0, r.amount])); }
    return (part: string, month: string) => m.get(`${part}|${month}`) ?? 0;
  }, [d.rows]);
  const monthTotal = (m: string) => sum(PARTS.map((p) => cells(p.key, m)));
  const share = (n: number) => (all.amount > 0 ? `${Math.round((n / all.amount) * 100)}%` : "0%");

  const go = (next: { period?: Period; source?: string | null }) => {
    const p = next.period ?? now.key, s = next.source === undefined ? picked?.key ?? null : next.source;
    const q = [p !== "12m" && `period=${p}`, s && `source=${s}`].filter(Boolean).join("&");
    restate(`/finance${q ? `?${q}` : ""}`);
  };

  const ytd = sum(d.rows.filter((r) => r.month >= `${thisYear}`).map((r) => r.amount));
  const before = sum(Object.values(d.lastYearToDate));
  const vs = change(ytd, before);
  const given = of(["gifts", "grants"]).amount;
  const thisMonth = d.today.slice(0, 7);
  const places = months.map((m) => ({ key: m, long: monthLabel(m, true), short: monthLabel(m).slice(0, 3), tiny: monthLabel(m).slice(0, 1) }));
  const inPicked = (m: string) => (picked ? cells(picked.key, m) : monthTotal(m));
  const best = months.reduce((a, m) => (inPicked(m) > inPicked(a) ? m : a), months[0]);
  const waiting = of(["unsorted"]);
  const campaigns = totals(d.campaigns, months).slice(0, 10);
  const left = totals(d.notCounted, months);

  return (
    <>
      <div className="fin-pick chips" role="group" aria-label="Which period">
        {periods.map((p) => <button key={p.key} type="button" className="chip" aria-pressed={p.key === now.key} onClick={() => go({ period: p.key })}>{p.label}</button>)}
      </div>
      {d.truncated && <p className="notice-plain" role="status">There are more payments than Salesforce sends at once, so these totals are short.</p>}
      {d.shop === "down" && <p className="notice-plain" role="status">The website shop didn&rsquo;t answer, so its sales aren&rsquo;t in these totals. Try again later.</p>}
      {d.shop === "short" && <p className="notice-plain" role="status">The website shop has more orders than the app reads at once, so its sales here are short.</p>}

      <Slab label="In short" figure={money(all.amount)} text={now.key === "12m" ? "received in the last 12 months" : now.key === String(thisYear) ? `received in ${thisYear} so far` : `received in ${now.key}`}
        facts={[
          { figure: money(given), text: <>from gifts and grants, {share(given)} of it</> },
          { figure: money(monthTotal(thisMonth)), text: <>in {monthLabel(thisMonth, true)} so far</> },
          vs ? { figure: vs, text: <>this year against the same day last year ({money(ytd)}, was {money(before)})</> }
            : { figure: money(ytd), text: <>this year so far. Nothing for {lastYear} to compare with</> },
        ]} />

      <Section id="fin-where" title="Where it came from" hint="Pick a line to follow it on its own. Payments received, less refunds, on the day the money came in.">
        <div className="fin-split">
          <ul className="fin-parts">
            {parts.map((p) => (
              <li key={p.key}>
                <button type="button" aria-pressed={p.key === picked?.key} onClick={() => go({ source: p.key === picked?.key ? null : p.key })}>
                  <PartMark tone={p.tone} picked={p.key === picked?.key} />
                  <span className="fin-name">{p.name}</span>
                  <b>{money(p.amount)}</b>
                  <span className="fin-share">{share(p.amount)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div>
            <p className="fin-read" aria-live="polite">
              {picked
                ? <><b>{picked.name}: {money(picked.amount)}</b> from {plural(picked.count, picked.key === "other" ? "order or fee" : "payment", picked.key === "other" ? "orders and fees" : "payments")}. Most in {monthLabel(best, true)}, {money(inPicked(best))}.</>
                : <><b>Everything: {money(all.amount)}.</b> Most in {monthLabel(best, true)}, {money(inPicked(best))}.</>}
            </p>
            <StackedColumns places={places} parts={parts} value={(p, i) => cells(p, months[i])} format={money} picked={picked?.key ?? null}
              summary={`Money received by month, ${now.label.toLowerCase()}, split by where it came from. ${money(all.amount)} in all, most in ${monthLabel(best, true)}.`} />
          </div>
        </div>
        <NotSorted amount={waiting.amount} payments={waiting.count} link={d.canSort} lead="isn’t sorted yet.">so it is kept apart.</NotSorted>
        <AsTable caption={`Money received by month and source, ${now.label.toLowerCase()}`} head={["Month", ...parts.map((p) => p.name), "Total"]}
          rows={[...months].reverse().map((m) => ({ key: m, cells: [monthLabel(m, true), ...parts.map((p) => money(cells(p.key, m))), <b key="t">{money(monthTotal(m))}</b>] }))} />
      </Section>

      <YearSoFar d={d} thisYear={thisYear} hasLastYear={hasLastYear} vs={vs} />

      <div className="dev-two">
        <Section id="fin-campaigns" title="Events and campaigns" hint={`Money recorded on a campaign in Salesforce, ${now.label.toLowerCase()}. The biggest first, up to 10.`}>
          {campaigns.length === 0 ? <p className="empty">No payment in this period is linked to a campaign.</p> : (
            <Meters rows={campaigns.map((c) => ({ key: c.name, name: c.name, share: c.amount / campaigns[0].amount, figure: money(c.amount), note: plural(c.count, "payment") }))} />
          )}
        </Section>
        <Section id="fin-left" title="Left out of the totals" hint="Records in Salesforce that brought in no money, and money given back.">
          {left.length === 0 ? <p className="empty">Nothing in this period.</p> : (
            <ul className="fin-left">
              {LEFT_OUT.flatMap((k) => { const l = left.find((x) => x.name === k); return l ? [<li key={k}><b>{k === "refunded" || k === "disputed" || k === "unconfirmed" ? money(l.amount) : count(l.count)}</b> <span>{LEFT_TEXT[k](l.count, l.amount)}</span></li>] : []; })}
            </ul>
          )}
        </Section>
      </div>

      <Section id="fin-notes" title="Reading these figures">
        <ul className="fin-notes">
          <li>Only money that came in counts, on the day it was paid. Pledges and unpaid installments don&rsquo;t.</li>
          <li>Amounts are before card processing fees, so WCF&rsquo;s bank deposits are a little lower.</li>
          <li>Refunds count once they are recorded in Salesforce. A refund made only in Stripe isn&rsquo;t taken off yet.</li>
          <li>Likely event money, such as golf teams and tickets, counts as Events until staff say it was a gift.</li>
          {parts.some((p) => p.key === "other") && <li>Shop and fees is {of(["shop"]).amount > 0 && <>{money(of(["shop"]).amount)} of website shop orders, with shipping</>}{of(["shop"]).amount > 0 && of(["fees"]).amount > 0 && " and "}{of(["fees"]).amount > 0 && <>{money(of(["fees"]).amount)} of service dog application fees</>}.</li>}
          {d.shop === "off" && <li>The website shop isn&rsquo;t connected, so its sales aren&rsquo;t here.</li>}
          <li>This is for watching how the year is going. WCF&rsquo;s books in QuickBooks are the record for taxes and audits.</li>
        </ul>
      </Section>
    </>
  );
}

/** The running total this year, with last year behind it once there is one. Always the calendar year, whatever is picked above. */
function YearSoFar({ d, thisYear, hasLastYear, vs }: { d: Received; thisYear: number; hasLastYear: boolean; vs: string | null }) {
  const main = running(d.rows, d.today, thisYear), back = running(d.rows, d.today, thisYear - 1);
  const places = Array.from({ length: 12 }, (_, i) => { const l = monthLabel(`${thisYear}-${String(i + 1).padStart(2, "0")}`, true).split(" ")[0]; return { key: String(i), long: l, short: l.slice(0, 3), tiny: l.slice(0, 1) }; });
  const last = main.filter((v) => v !== null).length - 1;
  const say = (v: number | null) => (v === null ? "Still to come" : money(v));
  return (
    <Section id="fin-year" title="The year so far" hint={hasLastYear ? `The total at the end of each month, added up from January. ${thisYear} is the line with dots.` : `The total at the end of each month, added up from January. Salesforce has nothing for ${thisYear - 1}, so there is no line to compare with yet.`}>
      {hasLastYear && (
        <ul className="line-key" aria-hidden="true"><li><i />{thisYear}</li><li><i className="behind" />{thisYear - 1}</li></ul>
      )}
      <LineChart places={places} format={money} domain={domainFor([...main, ...(hasLastYear ? back : [])].filter((v): v is number => v !== null), { zero: true })}
        series={[{ key: "now", name: String(thisYear), look: "main", values: main }, ...(hasLastYear ? [{ key: "back", name: String(thisYear - 1), look: "back" as const, values: back }] : [])]}
        summary={`Running total of money received in ${thisYear}: ${money(main[last] ?? 0)} by ${places[last].long}${hasLastYear && vs ? `, ${vs} against the same day last year` : ""}.`}
        tip={(i) => (
          <>
            <span className="tip-main">{main[i] === null ? "Still to come" : money(main[i])}</span>
            {hasLastYear && <span>{thisYear - 1}: {say(back[i])}</span>}
          </>
        )} />
      <AsTable caption="Running total by month" head={["By the end of", String(thisYear), ...(hasLastYear ? [String(thisYear - 1)] : [])]}
        rows={places.map((p, i) => ({ key: p.key, cells: [p.long, say(main[i]), ...(hasLastYear ? [say(back[i])] : [])] }))} />
    </Section>
  );
}
