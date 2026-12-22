import "../styles/development.css";
import { Bars } from "../components/Bars";
import { Section } from "../components/Section";
import { shortDate } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import { change, count, devApi, money, monthLabel, plural, useDev } from "../lib/development-api";
import {
  OUTCOME_PERIODS, type DevelopmentOverview, type GrantsData, type OutcomesData, type OutcomesPeriod, type RecurringRow, type ShopData, type SignupsData,
} from "../lib/development";

type View = "overview" | "grants" | "report";
const VIEWS: { key: View; href: string; label: string }[] = [
  { key: "overview", href: "/development", label: "Gifts and donors" },
  { key: "grants", href: "/development/grants", label: "Grants" },
  { key: "report", href: "/development/report", label: "Funder report" },
];

/** Development: gifts, donors, shop and newsletter; the grant pipeline; the funder report. WCF Development permission set only. */
export function DevelopmentPage({ view, period }: { view: View; period: OutcomesPeriod }) {
  return (
    <>
      <div className="page-head no-print">
        <h1>Development</h1>
        <p className="fresh">Gifts, donors, grants and what WCF&rsquo;s programs did, from Salesforce, the website shop and Mailchimp.</p>
      </div>
      <nav className="chips no-print" aria-label="Development pages">
        {VIEWS.map((v) => (
          <a key={v.key} href={v.href} onClick={onLink} className="chip chip-link" aria-current={view === v.key ? "page" : undefined}>{v.label}</a>
        ))}
        <a href="/donor-geography" onClick={onLink} className="chip chip-link">Donor map</a>
      </nav>
      {view === "overview" && <Overview />}
      {view === "grants" && <Grants />}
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
      {d && <Gifts d={d} />}
      {d && <Recurring d={d} />}
      {d && <Lapsed d={d} />}
      {!err && <Signups />}
      {!err && <Shop />}
    </>
  );
}

const Out = ({ href, children }: { href: string | null; children: string }) =>
  href ? <a href={href} target="_blank" rel="noopener noreferrer">{children}<span className="sr-only"> (opens Salesforce)</span></a> : <>{children}</>;

function Gifts({ d }: { d: DevelopmentOverview }) {
  const g = d.gifts;
  const vsLast = change(g.yearToDate.amount, g.lastYearToDate.amount);
  return (
    <>
      <Section id="dev-gifts" title="Gifts" available={g.available}>
        {g.truncated && <p className="notice-plain" role="status">There are more gifts than Salesforce sends at once, so these totals are short.</p>}
        <dl className="facts dev-facts">
          <div><dt>This year so far</dt><dd>{money(g.yearToDate.amount)}</dd><dd className="fact-sub">{plural(g.yearToDate.gifts, "gift")} from {plural(g.yearToDate.donors, "donor")}</dd></div>
          <div><dt>Same time last year</dt><dd>{money(g.lastYearToDate.amount)}</dd><dd className="fact-sub">{vsLast ? `${vsLast} this year` : "Nothing to compare"}</dd></div>
          <div><dt>Last {g.recentDays} days</dt><dd>{money(g.recent.amount)}</dd><dd className="fact-sub">{plural(g.recent.gifts, "gift")}</dd></div>
          <div><dt>Thank-you not recorded</dt><dd>{count(g.thanksWaiting)}</dd><dd className="fact-sub">gifts in the last {g.thanksDays} days</dd></div>
        </dl>
        <p className="hint">A gift is a won donation, major gift, grant, in-kind or matching gift in Salesforce. Service dog application fees and test records aren&rsquo;t counted. Last year in all: {money(g.lastYear.amount)}.</p>
      </Section>
      {g.available && (
        <Section id="dev-months" title="Given by month" hint="The last 12 months. The current month is so far.">
          <Bars
            rows={g.months.map((m) => ({ key: m.month, label: monthLabel(m.month, true), short: monthLabel(m.month).slice(0, 3), value: m.amount }))}
            measure="Given" format={money}
            summary={`Gifts by month for the last 12 months. ${g.months.length ? `This month so far: ${money(g.months[g.months.length - 1].amount)}.` : ""}`}
            extra={[
              { head: "Gifts", cell: (k) => count(g.months.find((m) => m.month === k)?.gifts ?? 0) },
              { head: "Donors", cell: (k) => count(g.months.find((m) => m.month === k)?.donors ?? 0) },
            ]}
          />
        </Section>
      )}
      {g.available && (
        <div className="dev-two">
          <Section id="dev-types" title="This year by kind of gift" count={g.types.length}>
            {g.types.length === 0 ? <p className="empty">No gifts yet this year.</p> : (
              <table className="dtable">
                <thead><tr><th scope="col">Kind</th><th scope="col">Given</th><th scope="col">Gifts</th></tr></thead>
                <tbody>{g.types.map((t) => <tr key={t.type}><th scope="row" data-label="Kind">{t.type}</th><td data-label="Given">{money(t.amount)}</td><td data-label="Gifts">{count(t.gifts)}</td></tr>)}</tbody>
              </table>
            )}
          </Section>
          <Section id="dev-campaigns" title="This year by campaign" count={g.campaigns.length} hint="The eight campaigns that raised the most.">
            {g.campaigns.length === 0 ? <p className="empty">No gifts yet this year.</p> : (
              <table className="dtable">
                <thead><tr><th scope="col">Campaign</th><th scope="col">Given</th><th scope="col">Donors</th></tr></thead>
                <tbody>{g.campaigns.map((t) => <tr key={t.campaign}><th scope="row" data-label="Campaign">{t.campaign}</th><td data-label="Given">{money(t.amount)}</td><td data-label="Donors">{count(t.donors)}</td></tr>)}</tbody>
              </table>
            )}
          </Section>
        </div>
      )}
      {g.available && (
        <Section id="dev-recent" title={`Gifts in the last ${g.recentDays} days`} count={g.recentGifts.length} hint="Newest first, up to 50. Names open in Salesforce.">
          {g.recentGifts.length === 0 ? <p className="empty">No gifts in the last {g.recentDays} days.</p> : (
            <table className="dtable">
              <thead><tr><th scope="col">Date</th><th scope="col">Donor</th><th scope="col">Amount</th><th scope="col">Kind</th><th scope="col">Campaign</th><th scope="col">Thank-you</th></tr></thead>
              <tbody>
                {g.recentGifts.map((r, i) => (
                  <tr key={i}>
                    <td data-label="Date">{shortDate(r.date)}</td>
                    <th scope="row" data-label="Donor"><Out href={r.donorUrl}>{r.donor}</Out></th>
                    <td data-label="Amount"><Out href={r.giftUrl}>{money(r.amount)}</Out></td>
                    <td data-label="Kind">{r.type}{r.recurring && <span className="muted small"> · recurring</span>}</td>
                    <td data-label="Campaign">{r.campaign ?? <span className="muted">None</span>}</td>
                    <td data-label="Thank-you">{r.thanked ? "Recorded" : <strong>Not yet</strong>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      )}
    </>
  );
}

function RecurringTable({ rows, ended }: { rows: RecurringRow[]; ended?: boolean }) {
  return (
    <table className="dtable">
      <thead>
        <tr><th scope="col">Donor</th><th scope="col">Amount</th><th scope="col">Status</th><th scope="col">{ended ? "Ended" : "Last paid"}</th><th scope="col">{ended ? "Why" : "What to look at"}</th></tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            <th scope="row" data-label="Donor"><Out href={r.url}>{r.donor}</Out></th>
            <td data-label="Amount">{money(r.amount)} <span className="muted small">{r.schedule.toLowerCase()}</span></td>
            <td data-label="Status">{r.status}</td>
            <td data-label={ended ? "Ended" : "Last paid"}>{shortDate(ended ? r.endedOn : r.lastPaidOn) || <span className="muted">Not recorded</span>}</td>
            <td data-label={ended ? "Why" : "What to look at"}>
              {ended ? (r.reason ?? <span className="muted">No reason recorded</span>)
                : r.failedPayments > 0 ? `${plural(r.failedPayments, "failed payment")} in Stripe`
                : r.status === "Paused" ? "Paused" : "No payment lately"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Recurring({ d }: { d: DevelopmentOverview }) {
  const r = d.recurring;
  return (
    <Section id="dev-recurring" title="Monthly and other recurring gifts" available={r.available}>
      <dl className="facts dev-facts">
        <div><dt>Active</dt><dd>{count(r.active)}</dd></div>
        <div><dt>Worth a month</dt><dd>{money(r.monthlyValue)}</dd></div>
        <div><dt>New this month</dt><dd>{count(r.newThisMonth)}</dd></div>
        <div><dt>Need a look</dt><dd>{count(r.attention.length)}</dd></div>
      </dl>
      <h3 className="dev-h3">Need a look</h3>
      <p className="hint">Lapsed or paused, or a card that failed in Stripe.</p>
      {r.attention.length === 0 ? <p className="empty">None right now.</p> : <RecurringTable rows={r.attention} />}
      <h3 className="dev-h3">Ended in the last {r.endedDays} days</h3>
      {r.ended.length === 0 ? <p className="empty">None.</p> : <RecurringTable rows={r.ended} ended />}
    </Section>
  );
}

function Lapsed({ d }: { d: DevelopmentOverview }) {
  const l = d.lapsed;
  const kept = l.priorDonors > 0 ? Math.round((l.retained / l.priorDonors) * 100) : null;
  return (
    <Section id="dev-lapsed" title="Donors who stopped giving" available={l.available}
      hint="Gave in the 12 months before last and nothing in the last 12 months. Biggest givers first, up to 50.">
      <dl className="facts dev-facts">
        <div><dt>Stopped giving</dt><dd>{count(l.count)}</dd></div>
        <div><dt>Gave again this year</dt><dd>{kept === null ? "–" : `${kept}%`}</dd><dd className="fact-sub">{count(l.retained)} of {count(l.priorDonors)} donors</dd></div>
        <div><dt>New or back</dt><dd>{count(l.newOrReturning)}</dd><dd className="fact-sub">gave this year, not last</dd></div>
      </dl>
      {l.leftOff > 0 && (
        <p className="notice-plain">
          {plural(l.leftOff, "donor")} left off this list: people who came in with the October 2026 contact import (never used for outreach), people marked deceased, and people marked do not contact.
        </p>
      )}
      {l.rows.length === 0 ? <p className="empty">No one to show.</p> : (
        <table className="dtable">
          <thead><tr><th scope="col">Donor</th><th scope="col">Last gift</th><th scope="col">On</th><th scope="col">Gave that year</th></tr></thead>
          <tbody>
            {l.rows.map((r, i) => (
              <tr key={i}>
                <th scope="row" data-label="Donor"><Out href={r.donorUrl}>{r.donor}</Out></th>
                <td data-label="Last gift">{money(r.lastGift)}</td>
                <td data-label="On">{shortDate(r.lastGiftOn)}</td>
                <td data-label="Gave that year">{money(r.priorYear)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

function Signups() {
  const { data: s, err } = useDev<SignupsData>(devApi.signups, "signups");
  return (
    <Section id="dev-signups" title="Newsletter sign-ups" hint="From Mailchimp, as counts only. No one's email address comes into the app.">
      {err && <p className="error" role="alert">{err}</p>}
      {!s && !err && <p className="empty">Loading…</p>}
      {s && !s.available && <p className="empty">Mailchimp didn&rsquo;t answer, or this Salesforce access can&rsquo;t reach it. Try again later.</p>}
      {s && s.available && (
        <>
          <dl className="facts dev-facts">
            <div><dt>On the list now</dt><dd>{s.subscribed === null ? "–" : count(s.subscribed)}</dd></div>
            <div><dt>Signed up, last 12 months</dt><dd>{count(s.signups)}</dd></div>
            <div><dt>Added by staff</dt><dd>{count(s.added)}</dd><dd className="fact-sub">imports, last 12 months</dd></div>
            <div><dt>Unsubscribed</dt><dd>{count(s.unsubscribes)}</dd><dd className="fact-sub">last 12 months</dd></div>
          </dl>
          {s.truncated && <p className="notice-plain" role="status">More than 5,000 changes in 12 months, so the oldest months are short.</p>}
          <Bars
            rows={s.months.map((m) => ({ key: m.month, label: monthLabel(m.month, true), short: monthLabel(m.month).slice(0, 3), value: m.signups }))}
            measure="Signed up" format={count} summary="Newsletter sign-ups by month for the last 12 months, not counting people added by staff."
            extra={[
              { head: "Added by staff", cell: (k) => count(s.months.find((m) => m.month === k)?.added ?? 0) },
              { head: "Unsubscribed", cell: (k) => count(s.months.find((m) => m.month === k)?.unsubscribes ?? 0) },
            ]}
          />
          {s.sources.length > 0 && (
            <table className="dtable dev-small-table">
              <caption className="hint">Where people signed up, last 12 months</caption>
              <thead><tr><th scope="col">Where</th><th scope="col">People</th></tr></thead>
              <tbody>{s.sources.map((x) => <tr key={x.source}><th scope="row" data-label="Where">{x.source}</th><td data-label="People">{count(x.count)}</td></tr>)}</tbody>
            </table>
          )}
        </>
      )}
    </Section>
  );
}

function Shop() {
  const { data: s, err } = useDev<ShopData>(devApi.shop, "shop");
  return (
    <Section id="dev-shop" title="Website shop" hint="Paid orders from the WooCommerce shop, read only. No buyer's name or address comes into the app.">
      {err && <p className="error" role="alert">{err}</p>}
      {!s && !err && <p className="empty">Loading…</p>}
      {s && !s.configured && <p className="empty">The shop isn&rsquo;t connected yet. It needs a read-only key from WooCommerce, added to the app by an admin.</p>}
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
      <Bars
        rows={s.months.map((m) => ({ key: m.month, label: monthLabel(m.month, true), short: monthLabel(m.month).slice(0, 3), value: m.sales }))}
        measure="Sales" format={money} summary="Shop sales by month for the last 12 months."
        extra={[{ head: "Orders", cell: (k) => count(s.months.find((m) => m.month === k)?.orders ?? 0) }]}
      />
      <div className="dev-two">
        <div>
          <h3 className="dev-h3">Best sellers, last 12 months</h3>
          {s.topProducts.length === 0 ? <p className="empty">No sales yet.</p> : (
            <table className="dtable">
              <thead><tr><th scope="col">Item</th><th scope="col">Sold</th><th scope="col">Sales</th></tr></thead>
              <tbody>{s.topProducts.map((p) => <tr key={p.name}><th scope="row" data-label="Item">{p.name}</th><td data-label="Sold">{count(p.quantity)}</td><td data-label="Sales">{money(p.sales)}</td></tr>)}</tbody>
            </table>
          )}
        </div>
        <div>
          <h3 className="dev-h3">Latest orders</h3>
          {s.recentOrders.length === 0 ? <p className="empty">No orders yet.</p> : (
            <table className="dtable">
              <thead><tr><th scope="col">Order</th><th scope="col">Date</th><th scope="col">Status</th><th scope="col">Total</th><th scope="col">State</th></tr></thead>
              <tbody>
                {s.recentOrders.map((o) => (
                  <tr key={o.number}>
                    <th scope="row" data-label="Order">#{o.number}</th>
                    <td data-label="Date">{shortDate(o.date)}</td>
                    <td data-label="Status">{o.status === "processing" ? <strong>To ship</strong> : o.status === "on-hold" ? "Awaiting payment" : o.status[0].toUpperCase() + o.status.slice(1)}</td>
                    <td data-label="Total">{money(o.total)}</td>
                    <td data-label="State">{o.state ?? <span className="muted">–</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}

// ── grants ───────────────────────────────────────────────────────────────────

function Grants() {
  const { data: g, err } = useDev<GrantsData>(devApi.grants, "grants");
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!g) return <p className="empty">Loading…</p>;
  if (!g.available) return <p className="empty">Your Salesforce access doesn&rsquo;t include grants, or there is no Grant record type.</p>;
  const asking = g.open.reduce((s, r) => s + r.requested, 0);
  const overdue = g.deliverables.rows.filter((r) => r.overdue).length;
  return (
    <>
      <Section id="gr-sum" title="Grant pipeline" hint="Opportunities with the Grant record type. Update them in Salesforce; this page reads them.">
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
          <table className="dtable">
            <thead><tr><th scope="col">Due</th><th scope="col">What</th><th scope="col">Grant</th><th scope="col">Funder</th></tr></thead>
            <tbody>
              {g.deliverables.rows.map((r, i) => (
                <tr key={i}>
                  <td data-label="Due">{shortDate(r.dueOn) || <span className="muted">No date</span>}{r.overdue && <strong className="late"> · Overdue</strong>}</td>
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
          <table className="dtable">
            <thead><tr><th scope="col">Grant</th><th scope="col">Stage</th><th scope="col">Asking</th><th scope="col">Decision</th><th scope="col">Next due</th><th scope="col">Owner</th></tr></thead>
            <tbody>
              {g.open.map((r, i) => (
                <tr key={i}>
                  <th scope="row" data-label="Grant"><Out href={r.url}>{r.name}</Out>{r.funder && r.funder !== r.name && <span className="muted small"> · {r.funder}</span>}{r.renewal && <span className="muted small"> · renewal</span>}</th>
                  <td data-label="Stage">{r.stage}</td>
                  <td data-label="Asking">{money(r.requested)}</td>
                  <td data-label="Decision">{shortDate(r.decisionOn) || "–"}{r.overdue && <strong className="late"> · Date passed</strong>}</td>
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
            <table className="dtable">
              <thead><tr><th scope="col">Grant</th><th scope="col">Amount</th><th scope="col">Awarded</th></tr></thead>
              <tbody>{g.awarded.map((r, i) => <tr key={i}><th scope="row" data-label="Grant"><Out href={r.url}>{r.name}</Out></th><td data-label="Amount">{money(r.amount)}</td><td data-label="Awarded">{shortDate(r.awardedOn)}</td></tr>)}</tbody>
            </table>
          )}
        </Section>
        <Section id="gr-ending" title="Grant periods ending soon" count={g.ending.length} hint="Awarded grants whose period ends in the next 90 days: time to report and ask about renewal.">
          {g.ending.length === 0 ? <p className="empty">None.</p> : (
            <table className="dtable">
              <thead><tr><th scope="col">Grant</th><th scope="col">Amount</th><th scope="col">Ends</th></tr></thead>
              <tbody>{g.ending.map((r, i) => <tr key={i}><th scope="row" data-label="Grant"><Out href={r.url}>{r.name}</Out></th><td data-label="Amount">{money(r.amount)}</td><td data-label="Ends">{shortDate(r.periodEndsOn)}</td></tr>)}</tbody>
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
      <div className="chips no-print" role="group" aria-label="Which period">
        {OUTCOME_PERIODS.map((p) => (
          <button key={p.key} type="button" className="chip" aria-pressed={period === p.key} onClick={() => navigate(`/development/report?period=${p.key}`)}>{p.label}</button>
        ))}
        <button type="button" className="btn-line" onClick={() => window.print()} disabled={!o}>Print or save as PDF</button>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {!o && !err && <p className="empty">Loading…</p>}
      {o && (
        <article className="panel funder-report" aria-labelledby="fr-title">
          <h2 id="fr-title">What Warriors Choice Foundation did: {label.toLowerCase()}</h2>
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
