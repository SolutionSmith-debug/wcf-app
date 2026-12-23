import "../styles/finance.css";
import { useRef, useState, type ReactNode } from "react";
import { AsTable, Dots, Meters, PairBars, Slab } from "./charts/parts";
import { StackedColumns } from "./charts/StackedColumns";
import { Section } from "./Section";
import { shortDate } from "../lib/format";
import { onLink } from "../lib/router";
import { change, count, money, monthLabel, plural } from "../lib/development-api";
import { NO_CAMPAIGN, type DevelopmentOverview, type DonorsBlock, type GiftsBlock, type LapsedBlock, type RecurringBlock, type RecurringRow } from "../lib/development";

/** A name that opens its Salesforce record, or just the name when there is no link. */
export const Out = ({ href, children }: { href: string | null; children: string }) =>
  href ? <a href={href} target="_blank" rel="noopener noreferrer">{children}<span className="sr-only"> (opens Salesforce)</span></a> : <>{children}</>;

const FIRST = 8;
/** The first rows of a long list, and the button that shows the rest. A list only a little longer is shown whole. */
function useFirst<T>(rows: T[], what: string): { shown: T[]; more: ReactNode } {
  const [all, setAll] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (rows.length <= FIRST + 2) return { shown: rows, more: null };
  // Closing takes away the rows above the button, so bring the button back into view.
  const flip = () => { setAll(!all); if (all) requestAnimationFrame(() => button.current?.scrollIntoView({ block: "center" })); };
  return {
    shown: all ? rows : rows.slice(0, FIRST),
    more: <p className="dev-more"><button ref={button} type="button" className="btn-line" aria-expanded={all} onClick={flip}>{all ? `Show the first ${FIRST}` : `Show all ${count(rows.length)} ${what}`}</button></p>,
  };
}

/** Money nobody has said was a gift or not. It is kept out of gift totals and shown apart, never guessed. */
export function NotSorted(props: { amount: number; payments: number; link: boolean; boxed?: boolean; lead: string; children: string }) {
  if (props.payments === 0) return null;
  return (
    <p className={props.boxed ? "notice-plain fin-wait" : "fin-wait"}>
      <i className="part p-open" aria-hidden="true" />{" "}
      <span>
        <b>{money(props.amount)} {props.lead}</b> Nobody has said if {props.payments === 1 ? "this payment was a gift" : `these ${count(props.payments)} payments were gifts`} or something else, {props.children}
        {props.link && <> <a href="/development/giving" onClick={onLink}>Say what they were</a></>}
      </span>
    </p>
  );
}

export const months = (rows: { month: string }[]) =>
  rows.map(({ month }) => ({ key: month, long: monthLabel(month, true), short: monthLabel(month).slice(0, 3), tiny: monthLabel(month).slice(0, 1) }));
const pct = (n: number, of: number): string => (of > 0 ? `${Math.round((n / of) * 100)}%` : "0%");

/** Gifts and donors on the Development page: the last 12 months in charts, then the lists staff work from. */
export function GivingDisplay({ d }: { d: DevelopmentOverview }) {
  const g = d.gifts, p = d.donors;
  return (
    <>
      {!g.available || !p.available ? <Section id="dev-gifts" title="Gifts" available={false}>{null}</Section> : (
        <>
          {g.truncated && <p className="notice-plain" role="status">There are more gifts than Salesforce sends at once, so these totals are short.</p>}
          {p.gifts > 0 ? <Headline p={p} /> : <p className="empty">Salesforce has no gifts in the last 12 months.</p>}
          <NotSorted amount={g.unsorted.amount} payments={g.unsorted.count} link boxed lead="more came in and isn’t counted on this page.">such as event tickets.</NotSorted>
          {p.gifts > 0 && <Charts g={g} p={p} />}
          <RecentGifts g={g} />
        </>
      )}
      <Recurring r={d.recurring} />
      <Lapsed l={d.lapsed} />
    </>
  );
}

function Headline({ p }: { p: DonorsBlock }) {
  return (
    <Slab label="In short" figure={money(p.amount)} text="given in the last 12 months, grants included"
      facts={[
        { figure: count(p.donors), text: <>donors, {count(p.fresh)} of them giving for the first time</> },
        { figure: money(p.typical), text: "the typical gift: half were larger, half smaller" },
        { figure: pct(p.again, p.donors), text: <>of donors gave more than once ({count(p.again)})</> },
      ]} />
  );
}

function Charts({ g, p }: { g: GiftsBlock; p: DonorsBlock }) {
  const vs = change(g.yearToDate.amount, g.lastYearToDate.amount);
  const best = g.months.reduce<GiftsBlock["months"][number] | null>((a, m) => (!a || m.amount > a.amount ? m : a), null);
  return (
    <>
      <div className="dev-two">
        <Section id="dev-months" title="Given by month" hint="The last 12 months. The current month is so far.">
          <p className="giv-read">
            <b>{money(g.yearToDate.amount)} this year so far</b> from {plural(g.yearToDate.donors, "donor")}.{" "}
            {vs ? <>That is {vs.startsWith("-") ? `down ${vs.slice(1)} from` : vs === "0%" ? "the same as" : `up ${vs.slice(1)} from`} the same time last year ({money(g.lastYearToDate.amount)}). Last year in all: {money(g.lastYear.amount)}.</> : "Salesforce has nothing from last year to compare it with."}
          </p>
          <StackedColumns places={months(g.months)} parts={[{ key: "given", name: "Given", tone: 1 }]} value={(_, i) => g.months[i].amount} format={money}
            summary={`Gifts by month for the last 12 months, ${money(p.amount)} in all. ${best && best.amount > 0 ? `Most in ${monthLabel(best.month, true)}, ${money(best.amount)}.` : ""}`}
            tip={(i) => <><span className="tip-main">{money(g.months[i].amount)}</span><span>{plural(g.months[i].gifts, "gift")} from {plural(g.months[i].donors, "donor")}</span></>} />
          <AsTable caption="Gifts by month" head={["Month", "Given", "Gifts", "Donors"]}
            rows={g.months.map((m) => ({ key: m.month, cells: [monthLabel(m.month, true), money(m.amount), count(m.gifts), count(m.donors)] })).reverse()} />
        </Section>
        <Section id="dev-new" title="New and returning donors" hint="Donors who gave each month, counted once a month. New means their first gift in Salesforce.">
          <p className="giv-read"><b>{pct(p.fresh, p.donors)} of the last 12 months&rsquo; donors are new.</b> {count(p.donors - p.fresh)} had given before.</p>
          <StackedColumns places={months(p.months)} legend parts={[{ key: "back", name: "Returning", tone: 3 }, { key: "fresh", name: "New", tone: 1 }]}
            value={(part, i) => (part === "fresh" ? p.months[i].fresh : p.months[i].back)} format={count}
            summary={`Donors by month for the last 12 months, new and returning. ${count(p.fresh)} of ${count(p.donors)} gave for the first time.`} />
          <AsTable caption="New and returning donors by month" head={["Month", "New", "Returning"]}
            rows={p.months.map((m) => ({ key: m.month, cells: [monthLabel(m.month, true), count(m.fresh), count(m.back)] })).reverse()} />
        </Section>
      </div>

      <div className="dev-two">
        <Sizes p={p} />
        <Section id="dev-top" title="Who gave the most" hint="The last 12 months. A donor is a household or an organization. Names open in Salesforce.">
          <p className="giv-read"><b>{p.top.length === 1 ? "One donor" : `These ${count(p.top.length)} donors`} gave {pct(p.topAmount, p.amount)} of the money.</b></p>
          <Meters rows={p.top.map((t, i) => ({
            key: String(i), name: <Out href={t.donorUrl}>{t.donor}</Out>, share: t.amount / (p.top[0].amount || 1), figure: money(t.amount), note: plural(t.gifts, "gift"),
          }))} />
        </Section>
      </div>

      <div className="dev-two">
        <Section id="dev-types" title="By kind of gift" hint="The last 12 months.">
          <Meters rows={g.types.map((t) => ({ key: t.type, name: t.type, share: t.amount / (g.types[0].amount || 1), figure: money(t.amount), note: plural(t.gifts, "gift") }))} />
        </Section>
        <Campaigns g={g} p={p} />
      </div>
    </>
  );
}

/** Money on no campaign is said in words: as a bar it is usually so long that the campaigns can't be told apart. */
function Campaigns({ g, p }: { g: GiftsBlock; p: DonorsBlock }) {
  const named = g.campaigns.filter((t) => t.campaign !== NO_CAMPAIGN), none = g.campaigns.find((t) => t.campaign === NO_CAMPAIGN);
  return (
    <Section id="dev-campaigns" title="By campaign" hint="The last 12 months, the campaigns that raised the most.">
      {none && none.amount > 0 && (
        <p className="giv-read">
          <b>{pct(none.amount, p.amount)} of the money ({money(none.amount)}) isn&rsquo;t on a campaign.</b> {named.length > 0 ? "The rest came from these." : "Gifts put on a campaign in Salesforce show here."}
        </p>
      )}
      {named.length > 0 && <Meters rows={named.map((t) => ({ key: t.campaign, name: t.campaign, share: t.amount / (named[0].amount || 1), figure: money(t.amount), note: plural(t.donors, "donor") }))} />}
    </Section>
  );
}

/** Which size of gift most donors choose, against which size brings in the money. */
function Sizes({ p }: { p: DonorsBlock }) {
  const used = p.sizes.map((s, i) => ({ ...s, i })).filter((s) => s.gifts > 0);
  const bands = used.length ? p.sizes.slice(used[0].i, used[used.length - 1].i + 1) : [];
  const name = (least: number) => {
    const next = p.sizes[p.sizes.findIndex((s) => s.least === least) + 1];
    return least === 0 ? `Under ${money(next.least)}` : next ? `${money(least)} to ${money(next.least - 1)}` : `${money(least)} and up`;
  };
  const large = p.sizes.filter((s) => s.least >= 1000);
  const many = large.reduce((n, s) => n + s.gifts, 0), much = large.reduce((n, s) => n + s.amount, 0);
  const share = (n: number, of: number, what: string) => ({ value: of > 0 ? n / of : 0, text: `${pct(n, of)} · ${what}` });
  return (
    <Section id="dev-sizes" title="Gift sizes" hint="How many gifts came in each size, and how much of the money they brought.">
      <p className="giv-read">
        <b>{many === 0 ? "No gift was $1,000 or more." : `${plural(many, "gift")} of $1,000 or more brought ${pct(much, p.amount)} of the money.`}</b> The largest was {money(p.largest)}.
      </p>
      <PairBars names={["Share of gifts", "Share of the money"]}
        rows={bands.map((s) => ({ key: String(s.least), name: name(s.least), bars: [share(s.gifts, p.gifts, plural(s.gifts, "gift")), share(s.amount, p.amount, money(s.amount))] }))} />
      <AsTable caption="Gifts by size, last 12 months" head={["Size", "Gifts", "Given"]} rows={bands.map((s) => ({ key: String(s.least), cells: [name(s.least), count(s.gifts), money(s.amount)] }))} />
    </Section>
  );
}

function RecentGifts({ g }: { g: GiftsBlock }) {
  const { shown, more } = useFirst(g.recentGifts, "gifts");
  return (
    <Section id="dev-recent" title={`Gifts in the last ${g.recentDays} days`} count={g.recent.gifts} hint="Newest first, up to 50. Names open in Salesforce.">
      {g.recentGifts.length === 0 ? <p className="empty">No gifts in the last {g.recentDays} days.</p> : (
        <>
          <p className="giv-read">
            <b>{money(g.recent.amount)} from {plural(g.recent.donors, "donor")}.</b>{" "}
            {g.thanksWaiting === 0 ? `Every gift in the last ${g.thanksDays} days has a thank-you recorded.` : `${plural(g.thanksWaiting, "gift")} in the last ${g.thanksDays} days ${g.thanksWaiting === 1 ? "has" : "have"} no thank-you recorded.`}
          </p>
          <table className="dtable brief">
            <thead><tr><th scope="col">Date</th><th scope="col">Donor</th><th scope="col">Amount</th><th scope="col">Kind</th><th scope="col">Campaign</th><th scope="col">Thank-you</th></tr></thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={i}>
                  <td data-label="Date">{shortDate(r.date)}</td>
                  <th scope="row" data-label="Donor"><Out href={r.donorUrl}>{r.donor}</Out></th>
                  <td data-label="Amount" className="amt"><Out href={r.giftUrl}>{money(r.amount)}</Out></td>
                  <td data-label="Kind">{r.type}{r.recurring && r.type !== "Recurring gift" && <span className="muted small"> · recurring</span>}</td>
                  <td data-label="Campaign">{r.campaign ?? <span className="muted">None</span>}</td>
                  <td data-label="Thank-you">{r.thanked ? "Recorded" : <strong>Not yet</strong>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {more}
        </>
      )}
      <p className="hint">
        A gift is money given for nothing in return, or the gift part when something came back, such as a golf team. Event tickets, shop orders, service dog
        application fees and refunds aren&rsquo;t gifts.
      </p>
    </Section>
  );
}

function RecurringTable({ rows, ended }: { rows: RecurringRow[]; ended?: boolean }) {
  return (
    <table className="dtable brief">
      <thead>
        <tr><th scope="col">Donor</th><th scope="col">Amount</th><th scope="col">Status</th><th scope="col">{ended ? "Ended" : "Last paid"}</th><th scope="col">{ended ? "Why" : "What to look at"}</th></tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            <th scope="row" data-label="Donor"><Out href={r.url}>{r.donor}</Out></th>
            <td data-label="Amount" className="amt">{money(r.amount)} <span className="muted small">{r.schedule.toLowerCase()}</span></td>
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

function Recurring({ r }: { r: RecurringBlock }) {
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

function Lapsed({ l }: { l: LapsedBlock }) {
  const { shown, more } = useFirst(l.rows, "donors");
  return (
    <Section id="dev-lapsed" title="Who gave again, and who stopped" available={l.available} hint="Donors from the 12 months before last, and if they gave in the last 12 months.">
      {l.priorDonors === 0 ? <p className="empty">Salesforce has no gifts from the 12 months before last, so there is no one to compare yet.</p> : (
        <>
          <p className="giv-read"><b>{count(l.retained)} of {count(l.priorDonors)} donors gave again ({pct(l.retained, l.priorDonors)}).</b> {count(l.count)} stopped. {plural(l.newOrReturning, "donor")} gave in the last 12 months but not the year before.</p>
          <Dots total={l.priorDonors} on={l.retained} />
          <h3 className="dev-h3">Stopped giving</h3>
          <p className="hint">Biggest givers first, up to 50.</p>
          {l.leftOff > 0 && (
            <p className="notice-plain">
              {plural(l.leftOff, "donor")} left off this list: people who came in with the October 2026 contact import (never used for outreach), people marked deceased, and people marked do not contact.
            </p>
          )}
          {l.rows.length === 0 ? <p className="empty">No one to show.</p> : (
            <table className="dtable brief">
              <thead><tr><th scope="col">Donor</th><th scope="col">Last gift</th><th scope="col">On</th><th scope="col">Gave that year</th></tr></thead>
              <tbody>
                {shown.map((r, i) => (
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
          {more}
        </>
      )}
    </Section>
  );
}
