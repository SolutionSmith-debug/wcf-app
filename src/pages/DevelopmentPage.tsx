import "../styles/development.css";
import type { ReactNode } from "react";
import { AsTable } from "../components/charts/parts";
import { StackedColumns } from "../components/charts/StackedColumns";
import { GivingDisplay, months, Out } from "../components/Giving";
import { JumpTo, Section } from "../components/Section";
import { addDays, shortDate, todayEt } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import { count, devApi, money, monthLabel, plural, useDev } from "../lib/development-api";
import {
  OUTCOME_PERIODS, type DevelopmentOverview, type GrantsData, type OutcomesData, type OutcomesPeriod, type ShopData, type SignupsData,
} from "../lib/development";
import { Filter } from "../components/Filter";
import { PageTabs } from "../components/PageTabs";
import { GrantAnswers } from "../components/grants/GrantAnswers";
import { ProgramResults } from "../components/grants/ProgramResults";
import { isConfirmed, type GrantAnswerList } from "../lib/grant-answers";
import { grantApi } from "../lib/grant-answers-api";

/** The same number of days ahead as My work (WCF_AppTodo.GRANT_DAYS). */
const GRANT_SOON_DAYS = 30;

type View = "overview" | "grants" | "results" | "asks" | "report";
/** The tabs inside Grants. */
const inGrants = (v: string): boolean => v === "grants" || v === "results" || v === "asks";
const VIEWS: { key: Exclude<View, "results" | "asks"> | "giving" | "thanks"; href: string; label: string; what: string }[] = [
  { key: "overview", href: "/development", label: "Overview", what: "How giving is going, and what is waiting on someone." },
  { key: "giving", href: "/development/giving", label: "Giving histories", what: "Each donor\u2019s gifts by year, and their giving history to download." },
  { key: "thanks", href: "/development/thank-yous", label: "Thank-yous", what: "Who is waiting for a thank-you, and the rules that add them." },
  { key: "grants", href: "/development/grants", label: "Grants", what: "What grant forms ask about WCF, the Resiliency Program\u2019s measured results, and the grants WCF has asked for and won." },
  { key: "report", href: "/development/report", label: "Funder report", what: "What WCF\u2019s programs did, in counts, to print for a funder." },
];

/** The tabs of Development. The donor map has its own address and is one of them, with no menu line (Seth, Dec 28 2026). */
export function DevelopmentTabs({ view }: { view: View | "giving" | "thanks" | "map" }) {
  return (
    <PageTabs className="no-print wrap" label="Development pages"
      tabs={[...VIEWS.map((v) => ({ href: v.href, label: v.label, on: (inGrants(view) ? "grants" : view) === v.key })), { href: "/donor-geography", label: "Donor map", on: view === "map" }]} />
  );
}

/** The heading and page links the Development pages share (also used by GivingPages.tsx). title: for a page about one donor. */
export function DevelopmentHead({ view, title }: { view: View | "giving" | "thanks"; title?: string }) {
  return (
    <>
      <div className="page-head no-print">
        <h1>{title ?? "Development"}</h1>
        {!title && <p className="fresh">{VIEWS.find((v) => v.key === (inGrants(view) ? "grants" : view))!.what}</p>}
      </div>
      <DevelopmentTabs view={view} />
    </>
  );
}

/** Development: gifts, donors, shop and newsletter; the grant pipeline; the funder report. WCF Development permission set only. */
export function DevelopmentPage({ view, period }: { view: View; period: OutcomesPeriod }) {
  return (
    <>
      <DevelopmentHead view={view} />
      {view === "overview" && <Overview />}
      {inGrants(view) && <GrantTabs view={view} />}
      {view === "grants" && <GrantAnswers />}
      {view === "results" && <ProgramResults />}
      {view === "asks" && <Grants />}
      {view === "report" && <Report period={period} />}
    </>
  );
}

// ── gifts and donors ─────────────────────────────────────────────────────────

function Overview() {
  const { data: d, err } = useDev(devApi.overview, "overview");
  return (
    <>
      {err && <p className="error" role="alert">{err}</p>}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && <GivingDisplay d={d} waiting={<Waiting d={d} />}><Signups /><Shop /></GivingDisplay>}
    </>
  );
}

/** What someone has to do next, each line with the page where it is done. My work has the same lists. */
function Waiting({ d }: { d: DevelopmentOverview }) {
  const { data: g, err } = useDev<GrantsData>(devApi.grants, "grants"), { data: f, err: fErr } = useDev<GrantAnswerList>(grantApi.list, "grant-answers");
  const facts = f?.answers.filter((a) => a.answer && (a.check || !isConfirmed(a, f.today))).length ?? 0;
  const { unsorted, thanksToDo } = d.gifts, look = d.recurring.attention.length;
  const soon = addDays(todayEt(), GRANT_SOON_DAYS);
  const late = g?.deliverables.rows.filter((r) => r.overdue).length ?? 0;
  const next = g?.deliverables.rows.filter((r) => !r.overdue && r.dueOn !== null && r.dueOn <= soon).length ?? 0;
  const items: { key: string; what: string; why?: string; go: ReactNode }[] = [];
  if (unsorted.count > 0) items.push({
    key: "sort", what: `${plural(unsorted.count, "payment")} to sort, ${money(unsorted.amount)}`, why: `Not counted here until someone says what ${unsorted.count === 1 ? "it was" : "they were"}.`,
    go: <a className="go" href="/development/giving#giving-check" onClick={onLink}>Sort {unsorted.count === 1 ? "it" : "them"}</a>,
  });
  if (thanksToDo) items.push({ key: "thanks", what: `${plural(thanksToDo, "thank-you")} to do`, go: <a className="go" href="/development/thank-yous" onClick={onLink}>Open thank-yous</a> });
  if (look > 0) items.push({
    key: "look", what: `${plural(look, "recurring gift")} ${look === 1 ? "needs" : "need"} a look`, why: "Lapsed or paused, or a card that failed.", go: <JumpTo className="go" id="dev-recurring">See {look === 1 ? "it" : "them"}</JumpTo>,
  });
  if (late + next > 0) items.push({
    key: "grants", what: late > 0 ? `${plural(late, "grant report")} overdue` : `${plural(next, "grant report")} due in the next ${GRANT_SOON_DAYS} days`,
    why: late > 0 && next > 0 ? `${count(next)} more due in the next ${GRANT_SOON_DAYS} days.` : undefined, go: <a className="go" href="/development/grants/asks#gr-due" onClick={onLink}>Open grants</a>,
  });
  if (facts > 0) items.push({
    key: "facts", what: `${plural(facts, "fact")} for grants to look at`, why: "Typed by hand, and marked to check or not confirmed in the last six months.",
    go: <a className="go" href="/development/grants" onClick={onLink}>Open the facts</a>,
  });
  return (
    <Section id="dev-waiting" title="Waiting on someone" count={items.length}>
      {items.length === 0 && g && !err && f && !fErr && <p className="empty">Nothing right now.</p>}
      <ul className="use-waiting">
        {items.map((x) => <li key={x.key}><div><b>{x.what}</b>{x.why && <p className="row-meta">{x.why}</p>}</div>{x.go}</li>)}
      </ul>
      {thanksToDo === null && d.gifts.available && <p className="hint">Salesforce didn&rsquo;t say how many thank-yous are waiting. <a className="link-btn" href="/development/thank-yous" onClick={onLink}>Open thank-yous</a></p>}
      {err && <p className="hint">Grant reports couldn&rsquo;t be checked just now. <a className="link-btn" href="/development/grants/asks" onClick={onLink}>Open grants</a></p>}
      {fErr && <p className="hint">The facts for grants couldn&rsquo;t be checked just now. <a className="link-btn" href="/development/grants" onClick={onLink}>Open the facts</a></p>}
    </Section>
  );
}

function Signups() {
  const { data: s, err } = useDev<SignupsData>(devApi.signups, "signups");
  return (
    <Section id="dev-signups" title="Newsletter sign-ups" hint="From Mailchimp, as counts only. No one's email address comes into the app."
      fold={s?.available ? <>{count(s.signups)} signed up in the last 12 months.</> : s ? "Mailchimp didn\u2019t answer." : err ? "Couldn\u2019t be read just now." : "Loading…"}>
      {err && <p className="error" role="alert">{err}</p>}
      {!s && !err && <p className="empty">Loading…</p>}
      {s && !s.available && <p className="empty">Mailchimp didn&rsquo;t answer, or this Salesforce access can&rsquo;t reach it. Try again later.</p>}
      {s && s.available && (
        <>
          <dl className="facts dev-facts">
            <div><dt>On the list now</dt><dd>{s.subscribed === null ? "–" : count(s.subscribed)}</dd></div>
            <div><dt>Signed up, last 12 months</dt><dd>{count(s.signups)}</dd></div>
            <div><dt>Added by import</dt><dd>{count(s.added)}</dd><dd className="fact-sub">or by staff, last 12 months</dd></div>
            <div><dt>Unsubscribed</dt><dd>{count(s.unsubscribes)}</dd><dd className="fact-sub">last 12 months</dd></div>
          </dl>
          <StackedColumns whole places={months(s.months)} parts={[{ key: "signups", name: "Signed up", tone: 1 }]} value={(_, i) => s.months[i].signups} format={count}
            summary={`Newsletter sign-ups by month for the last 12 months, ${count(s.signups)} in all, not counting people added by import or by staff.`}
            tip={(i) => <><span className="tip-main">{count(s.months[i].signups)}</span><span>signed up, {count(s.months[i].unsubscribes)} unsubscribed</span></>} />
          <AsTable caption="Newsletter sign-ups by month" head={["Month", "Signed up", "Added by import", "Unsubscribed"]}
            rows={s.months.map((m) => ({ key: m.month, cells: [monthLabel(m.month, true), count(m.signups), count(m.added), count(m.unsubscribes)] })).reverse()} />
        </>
      )}
    </Section>
  );
}

function Shop() {
  const { data: s, err } = useDev<ShopData>(devApi.shop, "shop");
  return (
    <Section id="dev-shop" title="Website shop" hint="Paid orders from the website shop: dates, totals and items. No buyer's name or address comes with them."
      fold={s?.available ? <>{money(s.yearToDate.sales)} in sales this year.</> : s ? (s.configured ? "The shop didn\u2019t answer." : "Not connected yet.") : err ? "Couldn\u2019t be read just now." : "Loading…"}>
      {err && <p className="error" role="alert">{err}</p>}
      {!s && !err && <p className="empty">Loading…</p>}
      {s && !s.configured && <p className="empty">The shop isn&rsquo;t connected yet. A website administrator makes its key in WooCommerce, under WCF App Link.</p>}
      {s && s.configured && !s.available && <p className="empty">The shop didn&rsquo;t answer. Try again later.</p>}
      {s && s.available && <ShopBody s={s} />}
    </Section>
  );
}

function ShopBody({ s }: { s: ShopData }) {
  return (
    <>
      {s.truncated && <p className="notice-plain" role="status">More orders than the app reads at once, so these totals are short.</p>}
      <dl className="facts dev-facts">
        <div><dt>Sales this year</dt><dd>{money(s.yearToDate.sales)}</dd><dd className="fact-sub">{plural(s.yearToDate.orders, "order")}</dd></div>
        <div><dt>Last {s.recentDays} days</dt><dd>{money(s.recent.sales)}</dd><dd className="fact-sub">{plural(s.recent.orders, "order")}</dd></div>
        <div><dt>Waiting to ship</dt><dd>{count(s.waitingToShip)}</dd></div>
        <div><dt>Refunded</dt><dd>{money(s.refunds.amount)}</dd><dd className="fact-sub">{plural(s.refunds.orders, "order")}, last 12 months</dd></div>
      </dl>
      <StackedColumns places={months(s.months)} parts={[{ key: "sales", name: "Sales", tone: 1 }]} value={(_, i) => s.months[i].sales} format={money}
        summary={`Shop sales by month for the last 12 months, ${money(s.months.reduce((n, m) => n + m.sales, 0))} in all.`}
        tip={(i) => <><span className="tip-main">{money(s.months[i].sales)}</span><span>{plural(s.months[i].orders, "order")}</span></>} />
      <AsTable caption="Shop sales by month" head={["Month", "Sales", "Orders"]}
        rows={s.months.map((m) => ({ key: m.month, cells: [monthLabel(m.month, true), money(m.sales), count(m.orders)] })).reverse()} />
      <h3 className="dev-h3">Best sellers, last 12 months</h3>
      {s.topProducts.length === 0 ? <p className="empty">No sales yet.</p> : (
        <table className="dtable brief">
          <thead><tr><th scope="col">Item</th><th scope="col">Sold</th><th scope="col">Sales</th></tr></thead>
          <tbody>{s.topProducts.map((p) => <tr key={p.name}><th scope="row" data-label="Item">{p.name}</th><td data-label="Sold">{count(p.quantity)}</td><td data-label="Sales" className="amt">{money(p.sales)}</td></tr>)}</tbody>
        </table>
      )}
    </>
  );
}

// ── grants ───────────────────────────────────────────────────────────────────

/** The parts of Grants: what to copy into a form, what changed for people, and the grants themselves. */
const GrantTabs = ({ view }: { view: View }) => (
  <PageTabs label="Grants" tabs={[
    { href: "/development/grants", label: "Facts for grants", on: view === "grants" }, { href: "/development/grants/results", label: "Resiliency results", on: view === "results" },
    { href: "/development/grants/asks", label: "Asked for and won", on: view === "asks" },
  ]} />
);

function Grants() {
  const { data: g, err } = useDev<GrantsData>(devApi.grants, "grants");
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!g) return <p className="empty">Loading…</p>;
  if (!g.available) return <p className="empty">Your Salesforce access doesn&rsquo;t include grants, or there is no Grant record type.</p>;
  const asking = g.open.reduce((s, r) => s + r.requested, 0);
  const overdue = g.deliverables.rows.filter((r) => r.overdue).length;
  return (
    <>
      <Section id="gr-sum" title="Grant pipeline" hint="Grants WCF has asked for or won. To change one, open it in Salesforce.">
        <dl className="facts dev-facts">
          <div><dt>Open asks</dt><dd>{count(g.open.length)}</dd><dd className="fact-sub">{money(asking)} asked</dd></div>
          <div><dt>Awarded, last 12 months</dt><dd>{money(g.awardedTotal)}</dd><dd className="fact-sub">{plural(g.awarded.length, "grant")}</dd></div>
          <div><dt>Declined, last 12 months</dt><dd>{count(g.declined)}</dd></div>
          <div><dt>Reports and forms due</dt><dd>{count(g.deliverables.rows.length)}</dd><dd className="fact-sub">{overdue ? `${count(overdue)} overdue` : `next ${g.deliverables.days} days`}</dd></div>
        </dl>
        {g.stages.length > 0 && (
          <ol className="stage-bar dev-stages" aria-label="Open grants by stage">
            {g.stages.map((s) => (
              <li key={s.stage}><span className="stage-n">{count(s.count)}</span><span className="stage-name">{s.stage}</span><span className="muted small">{money(s.requested)}</span></li>
            ))}
          </ol>
        )}
      </Section>
      <Section id="gr-due" title="Reports and forms due" count={g.deliverables.rows.length} available={g.deliverables.available}
        hint={`Grant deliverables not yet marked done, due in the next ${g.deliverables.days} days or already late.`}>
        {g.deliverables.rows.length === 0 ? <p className="empty">Nothing due.</p> : (
          <table className="dtable brief">
            <thead><tr><th scope="col">Due</th><th scope="col">What</th><th scope="col">Grant</th><th scope="col">Funder</th></tr></thead>
            <tbody>
              {g.deliverables.rows.map((r, i) => (
                <tr key={i}>
                  <td data-label="Due">{shortDate(r.dueOn) || <span className="muted">No date</span>}{r.overdue && <> <span className="tag-overdue">Overdue</span></>}</td>
                  <th scope="row" data-label="What"><Out href={r.url}>{r.type}</Out></th>
                  <td data-label="Grant">{r.grant ?? "–"}</td>
                  <td data-label="Funder">{r.funder ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
      <Section id="gr-open" title="Open asks" count={g.open.length} hint="Soonest decision first.">
        {g.open.length === 0 ? <p className="empty">No open grant asks.</p> : (
          <table className="dtable brief">
            <thead><tr><th scope="col">Grant</th><th scope="col">Stage</th><th scope="col">Asking</th><th scope="col">Decision</th><th scope="col">Next due</th><th scope="col">Owner</th></tr></thead>
            <tbody>
              {g.open.map((r, i) => (
                <tr key={i}>
                  <th scope="row" data-label="Grant"><Out href={r.url}>{r.name}</Out>{r.funder && r.funder !== r.name && <span className="muted small"> · {r.funder}</span>}{r.renewal && <span className="muted small"> · renewal</span>}</th>
                  <td data-label="Stage">{r.stage}</td>
                  <td data-label="Asking" className="amt">{money(r.requested)}</td>
                  <td data-label="Decision">{shortDate(r.decisionOn) || "–"}{r.overdue && <> <span className="tag">Decision date passed</span></>}</td>
                  <td data-label="Next due">{shortDate(r.nextDueOn) || "–"}</td>
                  <td data-label="Owner">{r.owner ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
      <div className="dev-two">
        <Section id="gr-won" title="Awarded, last 12 months" count={g.awarded.length}>
          {g.awarded.length === 0 ? <p className="empty">None.</p> : (
            <table className="dtable brief">
              <thead><tr><th scope="col">Grant</th><th scope="col">Amount</th><th scope="col">Awarded</th></tr></thead>
              <tbody>{g.awarded.map((r, i) => <tr key={i}><th scope="row" data-label="Grant"><Out href={r.url}>{r.name}</Out></th><td data-label="Amount" className="amt">{money(r.amount)}</td><td data-label="Awarded">{shortDate(r.awardedOn)}</td></tr>)}</tbody>
            </table>
          )}
        </Section>
        <Section id="gr-ending" title="Grant periods ending soon" count={g.ending.length} hint="Awarded grants whose period ends in the next 90 days: time to report and ask about renewal.">
          {g.ending.length === 0 ? <p className="empty">None.</p> : (
            <table className="dtable brief">
              <thead><tr><th scope="col">Grant</th><th scope="col">Amount</th><th scope="col">Ends</th></tr></thead>
              <tbody>{g.ending.map((r, i) => <tr key={i}><th scope="row" data-label="Grant"><Out href={r.url}>{r.name}</Out></th><td data-label="Amount" className="amt">{money(r.amount)}</td><td data-label="Ends">{shortDate(r.periodEndsOn)}</td></tr>)}</tbody>
            </table>
          )}
        </Section>
      </div>
    </>
  );
}

// ── the funder report ────────────────────────────────────────────────────────

function Report({ period }: { period: OutcomesPeriod }) {
  const { data: o, err } = useDev<OutcomesData>(() => devApi.outcomes(period), `outcomes-${period}`);
  const label = OUTCOME_PERIODS.find((p) => p.key === period)?.label ?? "";
  return (
    <>
      <Filter label="Period" className="no-print">
        {OUTCOME_PERIODS.map((p) => (
          <button key={p.key} type="button" className="chip" aria-pressed={period === p.key} onClick={() => navigate(`/development/report?period=${p.key}`)}>{p.label}</button>
        ))}
      </Filter>
      {err && <p className="error" role="alert">{err}</p>}
      {!o && !err && <p className="empty">Loading…</p>}
      {o && (
        <article className="panel funder-report" aria-labelledby="fr-title">
          <div className="fr-head">
            <h2 id="fr-title">What Warriors Choice Foundation did: {label.toLowerCase()}</h2>
            <button type="button" className="btn-line no-print" onClick={() => window.print()}>Print or save as PDF</button>
          </div>
          <p className="fr-period">{o.from ? `${shortDate(o.from)} to ${shortDate(o.to)}` : `Everything recorded, to ${shortDate(o.to)}`}</p>
          <h3>Resiliency program</h3>
          <dl className="facts fr-facts">
            <div><dt>People who started (intake check-in)</dt><dd>{count(o.resiliency.intakes)}</dd></div>
            <div><dt>Classes started</dt><dd>{count(o.resiliency.classesStarted)}</dd></div>
            <div><dt>People in those classes</dt><dd>{count(o.resiliency.enrolled)}</dd></div>
            <div><dt>People who finished the course</dt><dd>{count(o.resiliency.finished)}</dd></div>
            <div><dt>Follow-up check-ins completed</dt><dd>{count(o.resiliency.checkins)}</dd><dd className="fact-sub">by {plural(o.resiliency.checkinPeople, "person", "people")}</dd></div>
          </dl>
          <h3>Service dog program</h3>
          <dl className="facts fr-facts">
            <div><dt>Applications received</dt><dd>{count(o.serviceDog.applications)}</dd></div>
            <div><dt>Dogs placed with a handler</dt><dd>{count(o.serviceDog.placements)}</dd></div>
            <div><dt>Active placements today</dt><dd>{count(o.serviceDog.activePlacementsNow)}</dd></div>
            <div><dt>Dogs in training today</dt><dd>{count(o.serviceDog.dogsInTrainingNow)}</dd></div>
          </dl>
          <h3>Community</h3>
          <dl className="facts fr-facts">
            <div><dt>Event and volunteer sign-ups</dt><dd>{count(o.community.signups)}</dd></div>
          </dl>
          <h3>Reach</h3>
          <dl className="facts fr-facts">
            <div><dt>People served</dt><dd>{count(o.people.served)}</dd><dd className="fact-sub">in a program above, counted once each</dd></div>
            <div><dt>States they live in</dt><dd>{count(o.people.states)}</dd></div>
          </dl>
          <p className="hint fr-note">
            Counts only, from WCF&rsquo;s Salesforce records on {shortDate(o.asOf)}. No names or personal details. Test records are left out. A person can
            appear in more than one line (for example, an intake and a finished course).
          </p>
        </article>
      )}
    </>
  );
}
