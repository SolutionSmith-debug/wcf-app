import "../styles/finance.css";
import type { ReactNode } from "react";
import { count, money, monthLabel, plural } from "../lib/development-api";
import { timeOfDay } from "../lib/format";
import {
  GRANT_CLICK_RATE, GRANT_MONTHLY, SOURCES, SPANS, adsIn, clickRate, each, paid,
  type AdCampaign, type Ads, type Block, type MarketingData, type Site, type SourceKey, type Span,
} from "../lib/marketing";
import { marketingErrorText, readMarketing } from "../lib/marketing-api";
import { restate } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { Filter } from "../components/Filter";
import { FirstRows } from "../components/FirstRows";
import { Section } from "../components/Section";
import { LineChart, domainFor } from "../components/charts/LineChart";
import { StackedColumns, type Part } from "../components/charts/StackedColumns";
import { AsTable, Meters, Slab } from "../components/charts/parts";

const ABOUT: Record<SourceKey, { name: string; shows: string; href: string; site: string }> = {
  meta: { name: "Meta ads", shows: "ads on Facebook and Instagram", href: "https://adsmanager.facebook.com/", site: "Meta Ads Manager" },
  google: { name: "Google Ads", shows: "the ads WCF pays Google for", href: "https://ads.google.com/", site: "Google Ads" },
  grant: { name: "Google Ad Grant", shows: "the free search ads Google gives WCF", href: "https://ads.google.com/", site: "Google Ads" },
  site: { name: "Google Analytics", shows: "visits to warriorschoice.org", href: "https://analytics.google.com/", site: "Google Analytics" },
};
const percent = (n: number | null) => (n === null ? "none yet" : `${(n * 100).toFixed(1)}%`);

/** What WCF's ads cost and brought in, and visits to the website. Super admins and community relations. It only reads. */
export function MarketingPage({ period }: { period: Span }) {
  const { data: d, err, reload, retry } = useData<MarketingData>(() => readMarketing(period), period, { text: marketingErrorText });
  return (
    <>
      <h1>Ads and website results</h1>
      <Filter label="Period" className="fin-pick">
        {SPANS.map((s) => <button key={s.key} type="button" className="chip" aria-pressed={s.key === period} onClick={() => restate(`/ads${s.key === "30d" ? "" : `?period=${s.key}`}`)}>{s.label}</button>)}
      </Filter>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && !err && <Results d={d} onRetry={reload} />}
    </>
  );
}

function Results({ d, onRetry }: { d: MarketingData; onRetry: () => void }) {
  const said = SPANS.find((s) => s.key === d.period)!.said, spent = paid(d), { meta, google, grant, site } = d;
  const none = SOURCES.every((s) => d[s].state === "off");
  const facts = [
    ...(grant.state === "ok" ? [{ figure: money(Math.round(grant.total.spend)), text: "of free Google Ad Grant ads used" }] : []),
    ...(site.state === "ok" ? [{ figure: count(site.total.visits), text: "visits to the website" }] : []),
  ];
  const part = spent && (meta.state !== "ok" || google.state !== "ok") ? (meta.state === "ok" ? " on Meta ads" : " on Google Ads") : " on ads";
  const lead = spent ? { figure: money(Math.round(spent.spend)), text: `spent${part} ${said}` } : facts.shift();
  const perClick = spent && each(spent.spend, spent.clicks);
  const asked = spent ? [{ figure: count(spent.clicks), text: <>clicks from those ads{perClick !== null && <>, {money(perClick)} each</>}</> }, ...facts] : facts;
  return (
    <>
      {none && <p className="notice-plain">Nothing is connected yet, so there are no figures to show. Each part of this page fills in once its account is connected.</p>}
      {lead && <Slab label="In short" figure={lead.figure} text={spent ? lead.text : `${lead.text} ${said}`} facts={asked} />}
      {(meta.state === "ok" || google.state === "ok") && <Paid d={d} said={said} />}
      {grant.state === "ok" && <Grant d={d} grant={grant} said={said} />}
      {site.state === "ok" && <Website d={d} site={site} said={said} />}
      <Section id="ad-links" title="Where this comes from">
        <ul className="rows">
          {SOURCES.map((s) => <li key={s}><span><b>{ABOUT[s].name}</b>: <State s={s} state={d[s].state} /></span></li>)}
        </ul>
        {SOURCES.some((s) => d[s].state === "down") && <div className="row-actions"><button type="button" className="btn-line" onClick={onRetry}>Try again</button></div>}
        <p className="hint">Read {timeOfDay(d.asOf)}. This page only reads. To change an ad or a budget, open the account itself.</p>
      </Section>
      {!none && (
        <Section id="ad-notes" title="How these are counted" fold="Each company counts in its own way.">
          <ul className="fin-notes">
            <li>The Ad Grant is free advertising from Google, up to {money(GRANT_MONTHLY)} a month. It is never added to what WCF spent.</li>
            <li>These figures aren&rsquo;t added to Finances. QuickBooks counts an ad when the bill is paid.</li>
            <li>A click on a Meta ad counts only when it opened a link.</li>
            <li>&ldquo;Results&rdquo; are what the Google Ads account was set up to count, such as a form sent. Meta counts a result differently for each kind of ad, so none is shown.</li>
            <li>Visits come from Google Analytics, which misses people who turn tracking off. One person can make many visits.</li>
            <li>The last day or two can still change, and the current month isn&rsquo;t over.</li>
          </ul>
        </Section>
      )}
    </>
  );
}

function State({ s, state }: { s: SourceKey; state: Block<object>["state"] }): ReactNode {
  const a = ABOUT[s];
  if (state === "ok") return <>connected. <a className="link-btn" href={a.href} target="_blank" rel="noopener">Open {a.site}<span className="sr-only"> (opens in a new tab)</span></a></>;
  if (state === "off") return <>not connected yet. It will show {a.shows}.</>;
  if (state === "refused") return <span className="error">it didn&rsquo;t let the app in. Someone who manages the account has to check the app&rsquo;s access.</span>;
  return <span className="error">it didn&rsquo;t answer just now, so its figures are missing.</span>;
}

const placesOf = (months: string[]) => months.map((m) => ({ key: m, long: monthLabel(m, true), short: monthLabel(m).slice(0, 3), tiny: monthLabel(m).slice(0, 1) }));

function Paid({ d, said }: { d: MarketingData; said: string }) {
  const on = (["meta", "google"] as const).filter((s) => d[s].state === "ok");
  const parts: Part[] = on.map((s) => ({ key: s, name: ABOUT[s].name, tone: s === "meta" ? 1 : 3 }));
  const spend = (s: string, m: string) => adsIn(d[s as "meta" | "google"], m).spend, all = (m: string) => on.reduce((t, s) => t + spend(s, m), 0);
  const top = d.months.reduce((a, m) => (all(m) > all(a) ? m : a), d.months[0]);
  const rows = on.flatMap((s) => { const b = d[s]; return b.state === "ok" ? b.campaigns.map((c) => ({ ...c, where: ABOUT[s].name })) : []; }).sort((a, b) => b.spend - a.spend);
  return (
    <Section id="ad-paid" title="Ads WCF pays for" hint="What was spent each month, over the last 12 months.">
      {all(top) > 0 ? (
        <>
          <p className="fin-read">Most in <b>{monthLabel(top, true)}, {money(Math.round(all(top)))}</b>.</p>
          <StackedColumns places={placesOf(d.months)} parts={parts} value={(p, i) => spend(p, d.months[i])} format={(n) => money(Math.round(n))} legend={parts.length > 1}
            summary={`Spent on ads by month. Most in ${monthLabel(top, true)}, ${money(Math.round(all(top)))}.`} />
          <AsTable caption="Spent on ads by month" head={["Month", ...parts.map((p) => p.name)]}
            rows={[...d.months].reverse().map((m) => ({ key: m, cells: [monthLabel(m, true), ...parts.map((p) => money(spend(p.key, m)))] }))} />
        </>
      ) : <p className="empty">Nothing was spent on ads in the last 12 months.</p>}
      <Campaigns rows={rows} said={said} where={on.length > 1} />
    </Section>
  );
}

function Campaigns({ rows, said, where }: { rows: (AdCampaign & { where?: string })[]; said: string; where?: boolean }) {
  if (!rows.length) return <p className="empty">No ads ran {said}.</p>;
  const results = rows.some((r) => r.results !== null);
  const line = (r: (typeof rows)[number], i: number) => {
    const cost = each(r.spend, r.clicks);
    return (
      <tr key={i}>
        <th scope="row" data-label="Campaign">{r.name}</th>
        {where && <td data-label="Where">{r.where}</td>}
        <td data-label="Cost">{money(r.spend)}</td>
        <td data-label="Shown">{plural(r.views, "time")}</td>
        <td data-label="Clicks">{count(r.clicks)}</td>
        <td data-label="Cost of a click">{cost === null ? "No clicks" : money(cost)}</td>
        {results && <td data-label="Results">{r.results === null ? "Not counted" : count(r.results)}</td>}
      </tr>
    );
  };
  return (
    <>
      <h3>Campaigns {said}</h3>
      <FirstRows rows={rows} what="campaigns">
        {(some) => (
          <table className="dtable">
            <caption className="sr-only">Campaigns {said}, highest cost first</caption>
            <thead><tr><th scope="col">Campaign</th>{where && <th scope="col">Where</th>}<th scope="col">Cost</th><th scope="col">Shown</th><th scope="col">Clicks</th><th scope="col">Cost of a click</th>{results && <th scope="col">Results</th>}</tr></thead>
            <tbody>{some.map(line)}</tbody>
          </table>
        )}
      </FirstRows>
    </>
  );
}

function Grant({ d, grant, said }: { d: MarketingData; grant: Ads; said: string }) {
  const month = d.today.slice(0, 7), name = monthLabel(month, true);
  const now = adsIn({ state: "ok", ...grant }, month), rate = clickRate(now), low = rate !== null && rate < GRANT_CLICK_RATE;
  const used = d.months.map((m) => adsIn({ state: "ok", ...grant }, m).spend);
  return (
    <Section id="ad-grant" title="Google Ad Grant" hint={`Free search ads from Google, up to ${money(GRANT_MONTHLY)} a month. What isn\u2019t used in a month is gone.`}>
      <Meters rows={[{ key: "now", name: `${name} so far`, share: now.spend / GRANT_MONTHLY, figure: money(Math.round(now.spend)), note: `of ${money(GRANT_MONTHLY)}` }]} />
      <p className={low ? "notice-plain" : undefined}>
        {rate === null ? <>No grant ads have been shown in {name} yet.</>
          : <>In {name}, <b>{percent(rate)}</b> of the times an ad was shown it was clicked. Google asks for at least {GRANT_CLICK_RATE * 100}% each month{low ? <>, and can switch the grant off after two months in a row under it.</> : "."}</>}
      </p>
      <h3>Grant used each month</h3>
      <StackedColumns places={placesOf(d.months)} parts={[{ key: "grant", name: "Ad Grant", tone: 1 }]} value={(_, i) => used[i]} format={(n) => money(Math.round(n))}
        summary={`Ad Grant used by month. ${money(Math.round(now.spend))} so far in ${name}.`} />
      <AsTable caption="Ad Grant by month" head={["Month", "Used", "Clicks", "Clicked when shown"]}
        rows={[...d.months].reverse().map((m) => { const f = adsIn({ state: "ok", ...grant }, m); return { key: m, cells: [monthLabel(m, true), money(f.spend), count(f.clicks), percent(clickRate(f))] }; })} />
      <Campaigns rows={grant.campaigns} said={said} />
    </Section>
  );
}

/** Google's names for how someone got here, in plain words. Any other name shows as Google writes it. */
const CHANNEL: Record<string, string> = {
  Direct: "Typed the address or used a bookmark", "Organic Search": "A search, not an ad", "Paid Search": "A search ad", "Organic Social": "Social media, not an ad", "Paid Social": "A social media ad",
  Email: "A link in an email", Referral: "A link on another website", Unassigned: "Google couldn\u2019t tell", "Cross-network": "A Google ad shown in several places", Display: "A picture ad on another website",
  "Organic Video": "A video, not an ad", "Paid Video": "A video ad", "Organic Shopping": "A shopping site, not an ad", "Paid Other": "Another kind of ad", SMS: "A link in a text message",
};

function Website({ d, site, said }: { d: MarketingData; site: Site; said: string }) {
  const visits = d.months.map((m) => site.months.find((x) => x.month === m)?.visits ?? 0), all = site.channels.reduce((s, c) => s + c.visits, 0);
  const people = d.months.map((m) => site.months.find((x) => x.month === m)?.visitors ?? 0);
  return (
    <Section id="ad-site" title="Visits to the website">
      <p className="fin-read"><b>{plural(site.total.visits, "visit")}</b> {said}, from about {plural(site.total.visitors, "person", "people")}.</p>
      <LineChart places={placesOf(d.months)} format={count} domain={domainFor(visits, { zero: true })} series={[{ key: "visits", name: "Visits", look: "main", values: visits }]}
        summary={`Website visits by month, over the last 12 months. ${count(visits.at(-1) ?? 0)} so far this month.`} tip={(i) => <><span className="tip-main">{plural(visits[i], "visit")}</span><span>{plural(people[i], "person", "people")}</span></>} />
      <AsTable caption="Website visits by month" head={["Month", "Visits", "People"]} rows={d.months.map((m, i) => ({ key: m, cells: [monthLabel(m, true), count(visits[i]), count(people[i])] })).reverse()} />
      {all > 0 && (
        <>
          <h3>How people got here {said}</h3>
          <Meters rows={site.channels.map((c) => ({ key: c.name, name: CHANNEL[c.name] ?? c.name, share: c.visits / all, figure: count(c.visits), note: `${Math.round((c.visits / all) * 100)}%` }))} />
        </>
      )}
    </Section>
  );
}
