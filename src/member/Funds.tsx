import "../styles/donor-pages.css";
import { GoalBar, cardId, day, goalWords } from "../components/SponsorCard";
import { CONTACT_EMAIL } from "../legal/links";
import type { MemberSponsor, MonthlyGift, Sponsorship } from "../lib/donor-pages";
import { money } from "../lib/format";
import { onLink } from "../lib/router";

const KIND: Record<Sponsorship["kind"], string> = { Dog: "Dog", Program: "Program", Event: "Event", Item: "Something WCF needs" };

/** A link to one listing: on the Sponsor page it only moves down the page. */
const Named = ({ l, home, className, children }: { l: Sponsorship; home: boolean; className?: string; children: string }) =>
  home ? <a className={className} href={`/member/sponsor#${cardId(l.code)}`} onClick={onLink}>{children}</a> : <a className={className} href={`#${cardId(l.code)}`}>{children}</a>;

/** Each fund and how close it is to its goal, one line each. home: shown on Home, away from the listings themselves. */
export function FundList({ list, home = false }: { list: Sponsorship[]; home?: boolean }) {
  return (
    <ul className="fund-list">
      {list.map((l) => (
        <li key={l.code}>
          <div className="fund-row"><Named className="go" l={l} home={home}>{l.title}</Named><span>{l.goal ? goalWords(l) : l.raised > 0 ? `${money(l.raised)} given so far` : "No gifts yet"}</span></div>
          <GoalBar l={l} />
          <p className="fund-what">{KIND[l.kind]}{l.purpose && `: ${l.purpose}`}</p>
        </li>
      ))}
    </ul>
  );
}

/** What this donor gives every month, and what it goes to. Nothing at all for someone who gives another way. */
export function MonthlyGifts({ d, home = false }: { d: MemberSponsor; home?: boolean }) {
  if (d.monthly.length === 0) return null;
  return (
    <section className="panel" aria-labelledby="monthly-h">
      <div className="panel-head"><h2 id="monthly-h">Your monthly {d.monthly.length > 1 ? "gifts" : "gift"}</h2></div>
      <ul className="monthly">{d.monthly.map((g, i) => <li key={i}><Monthly g={g} l={d.listings.find((x) => x.code === g.code) ?? null} home={home} /></li>)}</ul>
      <p className="hint">To change or stop a monthly gift, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </section>
  );
}

function Monthly({ g, l, home }: { g: MonthlyGift; l: Sponsorship | null; home: boolean }) {
  return (
    <>
      <p className="monthly-top"><b>{money(g.amount)}</b> a month {l ? <>goes to <Named className="link-btn" l={l} home={home}>{l.title}</Named></> : g.code ? <>goes to sponsorship {g.code}</> : "goes where WCF needs it"}</p>
      <p className="monthly-dates">You&rsquo;ve given {money(g.given)} since {day(g.since)}. Last gift: {day(g.last)}.</p>
      {!g.code && <p>It isn&rsquo;t set to one dog, program or event, so WCF uses it across its work. <a className="go" href="/member/impact" onClick={onLink}>See where the money goes</a></p>}
      {l && l.state === "open" && (
        <>
          {l.purpose && <p>It pays for: {l.purpose}</p>}
          {l.goal !== null && <div className="sp-given"><p className="sp-goal"><b>{goalWords(l)}</b></p><GoalBar l={l} /><p>{money(l.raised)} given of {money(l.goal)} by everyone</p></div>}
        </>
      )}
      {/* Funded or closed: what donors were told would happen, and never why. */}
      {l && l.state !== "open" && <p>{l.title} {l.state === "funded" ? "has reached its goal" : "isn’t open for new gifts any more"}. What happens to your next gifts: {l.fallback ?? "WCF uses them for its programs."}</p>}
      {l && home && l.media.length > 0 && <p><a className="go" href={`/member/sponsor#${cardId(l.code)}`} onClick={onLink}>See photos of what gifts to {l.title} pay for</a></p>}
    </>
  );
}
