import "../styles/charts.css";
import "../styles/development.css";
import "../styles/finance.css";
import { useMemo } from "react";
import { change, count, devErrorText, money, monthLabel, plural, receivedApi } from "../lib/development-api";
import {
  LEFT_OUT, SOURCES, periodMonths, sum, totals, type LeftOut, type Period, type Received, type Source,
} from "../lib/finance";
import { useMyTrack } from "../lib/my-track";
import { onLink, restate } from "../lib/router";
import type { SpendingMonths } from "../lib/time";
import { financeTab, type FinanceView } from "../lib/tracks";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { Section } from "../components/Section";
import { YearSoFar } from "../components/YearSoFar";
import { PartMark, StackedColumns, type Part } from "../components/charts/StackedColumns";
import { AsTable, Meters, Slab } from "../components/charts/parts";
import { BooksView } from "./BooksPage";
import { CardsView } from "./CardsPage";
import { InvoicesView } from "./InvoicesPage";
import { FundTrackerView } from "./FundTrackerPage";
import { SpendingView } from "./SpendingPage";
import { StripeBooksView } from "./StripeBooksPage";
import { Filter } from "../components/Filter";
import { PageTabs } from "../components/PageTabs";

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

/** What follows the figure at the start of each line, which is not said again. */
const LEFT_TEXT: Record<LeftOut, (n: number) => string> = {
  refunded: (n) => `given back on ${plural(n, "payment")}, already taken off.`,
  disputed: (n) => `on ${plural(n, "payment")} the donor's bank is disputing. Counted again if WCF wins.`,
  unconfirmed: (n) => `on ${plural(n, "website gift")} Stripe hasn't confirmed. Counted once it does.`,
  not_paid: (n) => `${n === 1 ? "record" : "records"} marked won with no payment received.`,
  no_amount: (n) => `${n === 1 ? "record" : "records"} marked won with no amount filled in.`,
  goods: (n) => `${n === 1 ? "gift" : "gifts"} of goods or services. WCF doesn't put a price on these.`,
};

const VIEWS: Record<FinanceView, { href: string; tab: string; what: string }> = {
  received: { href: "/finance", tab: "Money received", what: "Money that came in, from Salesforce and the website shop." },
  use: { href: "/finance/use", tab: "Use of funds", what: "What donors sponsored, and how WCF used its money." },
  spending: { href: "/finance/spending", tab: "Spending", what: "What it costs to run WCF, from QuickBooks." },
  cards: { href: "/finance/cards", tab: "Card statements", what: "What WCF's credit cards owe, when it is due, and what they cost." },
  invoices: { href: "/finance/invoices", tab: "Instructor invoices", what: "What instructors bill for, held against the record of each class." },
  stripe: { href: "/finance/stripe", tab: "Stripe to QuickBooks", what: "Card payments sorted and added to QuickBooks." },
  time: { href: "/finance/staff-time", tab: "Staff time", what: "What the time staff log costs WCF." },
};

/** Finances: money received (Development or Spending role), use of funds (super admins and the Donor pages role), spending and staff time (Spending role). Seth, Dec 23 2026. */
export function FinancesPage(props: { view: FinanceView; period: Period; source: string | null; months: SpendingMonths }) {
  const track = useMyTrack();
  const views = (Object.keys(VIEWS) as FinanceView[]).filter((v) => v === props.view || financeTab(track, v));
  // A tab that isn't theirs, from a typed address: nothing on it is asked for.
  const open = financeTab(track, props.view) ? props.view : null;
  return (
    <>
      <div className="page-head">
        <h1>Finances</h1>
        <p className="fresh">{VIEWS[props.view].what}</p>
      </div>
      <PageTabs className="wrap" label="Finances pages" tabs={views.map((v) => ({ href: VIEWS[v].href, label: VIEWS[v].tab, on: props.view === v }))} />
      <p className="tabs-note">Each tab is counted its own way, from its own records. Don&rsquo;t add them together or compare them.</p>
      {!open && <p className="notice-plain" role="alert">This tab isn&rsquo;t part of your sign-in. If you need it for your work, a super admin can give you its role on Staff access.</p>}
      {open === "received" && <MoneyReceived period={props.period} source={props.source} />}
      {open === "use" && <FundTrackerView />}
      {open === "spending" && <BooksView period={props.period} picked={props.source} />}
      {open === "cards" && <CardsView />}
      {open === "invoices" && <InvoicesView />}
      {open === "stripe" && <StripeBooksView />}
      {open === "time" && <SpendingView months={props.months} />}
    </>
  );
}

function MoneyReceived({ period, source }: { period: Period; source: string | null }) {
  const { data: d, err, retry } = useData<Received>(receivedApi, "received", { keep: true, text: devErrorText });
  return (
    <>
      {err && <LoadError err={err} retry={retry} />}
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
  const shop = of(["shop"]).amount, fees = of(["fees"]).amount;
  const lineNote: Partial<Record<PartKey, string>> = {
    events: "Likely event money, such as golf teams and tickets, counts here until staff say it was a gift.",
    other: [shop > 0 && `${money(shop)} of website shop orders, with shipping`, fees > 0 && `${money(fees)} of service dog application fees`].filter(Boolean).join(" and ") + ".",
  };

  return (
    <>
      <Filter label="Period" className="fin-pick">
        {periods.map((p) => <button key={p.key} type="button" className="chip" aria-pressed={p.key === now.key} onClick={() => go({ period: p.key })}>{p.label}</button>)}
      </Filter>
      {d.truncated && <p className="notice-plain" role="status">There are more payments than Salesforce sends at once, so these totals are short.</p>}
      {d.shop === "down" && <p className="notice-plain" role="status">The website shop didn&rsquo;t answer, so its sales aren&rsquo;t in these totals. Try again later.</p>}
      {d.shop === "short" && <p className="notice-plain" role="status">The website shop has more orders than the app reads at once, so its sales here are short.</p>}

      <Slab label="In short" figure={money(all.amount)} text={`received in ${now.key === "12m" ? "the last 12 months" : now.key === String(thisYear) ? `${thisYear} so far` : now.key}, from Salesforce${d.shop === "off" || d.shop === "down" ? "" : " and the website shop"}`}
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
                <button type="button" className="cut" aria-pressed={p.key === picked?.key} onClick={() => go({ source: p.key === picked?.key ? null : p.key })}>
                  <PartMark tone={p.tone} picked={p.key === picked?.key} />
                  <span className="fin-name">{p.name}</span>
                  <b>{money(p.amount)}</b>
                  <span className="fin-share">{share(p.amount)}</span>
                </button>
                {lineNote[p.key] && <p className="fin-line-note">{lineNote[p.key]}</p>}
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
        {waiting.count > 0 && (
          <p className="fin-wait"><i className="part p-open" aria-hidden="true" />{" "}
            <span>
              <b>{money(waiting.amount)} isn&rsquo;t sorted yet.</b> Nobody has said if {waiting.count === 1 ? "this payment was a gift" : `these ${count(waiting.count)} payments were gifts`} or something else, so it is kept apart.
              {d.canSort && <> <a className="link-btn" href="/development/giving#giving-check" onClick={onLink}>Open payments to sort</a></>}
            </span>
          </p>
        )}
        <AsTable caption={`Money received by month and source, ${now.label.toLowerCase()}`} head={["Month", ...parts.map((p) => p.name), "Total"]}
          rows={[...months].reverse().map((m) => ({ key: m, cells: [monthLabel(m, true), ...parts.map((p) => money(cells(p.key, m))), <b key="t">{money(monthTotal(m))}</b>] }))} />
      </Section>

      <YearSoFar id="fin-year" rows={d.rows} today={d.today} vs={vs && `${vs} against the same day last year`} what="money received" from="Salesforce" />

      <div className="dev-two">
        <Section id="fin-campaigns" title="Events and campaigns" hint={`Money recorded on a campaign in Salesforce, ${now.label.toLowerCase()}. The biggest first, up to 10.`}>
          {campaigns.length === 0 ? <p className="empty">No payment in this period is linked to a campaign.</p> : (
            <Meters rows={campaigns.map((c) => ({ key: c.name, name: c.name, share: c.amount / campaigns[0].amount, figure: money(c.amount), note: plural(c.count, "payment") }))} />
          )}
        </Section>
        <Section id="fin-left" title="Left out of the totals" hint="Records in Salesforce that brought in no money, and money given back.">
          {left.length === 0 ? <p className="empty">Nothing in this period.</p> : (
            <ul className="fin-left">
              {LEFT_OUT.flatMap((k) => { const l = left.find((x) => x.name === k); return l ? [<li key={k}><b>{k === "refunded" || k === "disputed" || k === "unconfirmed" ? money(l.amount) : count(l.count)}</b> <span>{LEFT_TEXT[k](l.count)}</span></li>] : []; })}
            </ul>
          )}
        </Section>
      </div>

      <Section id="fin-notes" title="How these are counted" fold="Only money that came in counts, on the day it was paid.">
        <ul className="fin-notes">
          <li>Pledges and unpaid installments don&rsquo;t count.</li>
          <li>Amounts are before card processing fees, so WCF&rsquo;s bank deposits are a little lower.</li>
          <li>Refunds count once they are recorded in Salesforce. A refund made only in Stripe isn&rsquo;t taken off yet.</li>
          <li>Development leaves likely event money out until staff say what it was, so more waits to be sorted there.</li>
          {d.shop === "off" && <li>The website shop isn&rsquo;t connected, so its sales aren&rsquo;t here.</li>}
          <li>This is for watching how the year is going. WCF&rsquo;s books in QuickBooks are the record for taxes and audits.</li>
        </ul>
      </Section>
    </>
  );
}
