import { useEffect } from "react";
import { SponsorCard } from "../components/SponsorCard";
import { CONTACT_EMAIL } from "../legal/links";
import { nearest, type Kind, type Sponsorship } from "../lib/donor-pages";
import { onLink } from "../lib/router";
import { listingPhotoUrl, memberApi, sponsorMedia } from "./api";
import { FundList, MonthlyGifts } from "./Funds";
import { OutLink, useMemberRead } from "./parts";

const GROUPS: [Kind, string][] = [["Dog", "Dogs"], ["Program", "Programs"], ["Event", "Events"], ["Item", "Things WCF needs"]];

/**
 * "Sponsor" (Seth, Dec 23 2026: "allow donors to sponsor specific dogs or events or things"). Giving happens on WCF's
 * own donation form, which gets the listing's code and nothing about the donor. A donor sees their own gifts and the
 * total, never anyone else's.
 */
export function SponsorPage({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.sponsor, onEnd);
  const all = r.data?.listings ?? [];
  const mine = all.filter((l) => l.mine > 0), rest = all.filter((l) => l.mine === 0), open = nearest(all);
  // From a link on Home to one of them: it isn't on the page until the list has loaded.
  const loaded = r.data !== null;
  useEffect(() => {
    if (loaded && location.hash) document.getElementById(location.hash.slice(1))?.focus();
  }, [loaded]);
  return (
    <>
      <h1>Sponsor</h1>
      <p className="lede">Put your gift toward one dog, program, event or thing WCF needs, and see what it pays for.</p>
      {!r.data && !r.problem && <p className="empty">Loading…</p>}
      {r.problem === "down" && (
        <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      )}
      {(r.problem === "off" || (r.data && all.length === 0)) && (
        <p className="notice-plain">Nothing is open to sponsor right now. New dogs, programs, events and needs will show here. You can still give from Home. <a className="go" href="/member" onClick={onLink}>Open Home</a></p>
      )}
      {r.data && <MonthlyGifts d={r.data} />}
      {open.length > 1 && (
        <section className="panel" aria-labelledby="how-h">
          <div className="panel-head"><h2 id="how-h">How each one is doing</h2></div>
          <p className="hint">The closest to its goal comes first.</p>
          <FundList list={open} />
        </section>
      )}
      {mine.length > 0 && <Group id="mine" title="Your sponsorships" list={mine} />}
      {GROUPS.map(([kind, title]) => {
        const list = rest.filter((l) => l.kind === kind);
        return list.length > 0 && <Group key={kind} id={kind.toLowerCase()} title={title} list={list} />;
      })}
      <section className="panel" aria-labelledby="know-h">
        <div className="panel-head"><h2 id="know-h">Before you give</h2></div>
        <ul className="plain-list">
          <li>Your gift is meant for what you picked, and WCF decides how it&rsquo;s spent. Each one says what happens if plans change.</li>
          <li>Sponsoring a dog helps pay for its care and training. It doesn&rsquo;t make the dog yours, and it has no part in who the dog goes to. To protect people&rsquo;s privacy, we don&rsquo;t share who that is.</li>
          <li>WCF doesn&rsquo;t give goods or services in return for a sponsorship.</li>
          <li>You pay on WCF&rsquo;s donation form, not in this app. A new gift can take a day to show here.</li>
          <li><a className="go" href="/member/impact" onClick={onLink}>See where the money goes across all of WCF</a></li>
        </ul>
        <p className="hint">Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
        <p className="fine">
          Warriors Choice Foundation, Inc., Florida registration number CH59368. A COPY OF THE OFFICIAL REGISTRATION AND FINANCIAL INFORMATION MAY BE OBTAINED FROM THE DIVISION OF
          CONSUMER SERVICES BY CALLING TOLL-FREE (800-435-7352) WITHIN THE STATE OR AT WWW.FDACS.GOV. REGISTRATION DOES NOT IMPLY ENDORSEMENT, APPROVAL, OR RECOMMENDATION BY THE STATE.
        </p>
      </section>
    </>
  );
}

function Group({ id, title, list }: { id: string; title: string; list: Sponsorship[] }) {
  return (
    <section className="sp-group" aria-labelledby={`sp-${id}`}>
      <h2 id={`sp-${id}`}>{title}</h2>
      <ul className="sp-list">
        {list.map((l) => <li key={l.code}><SponsorCard l={l} photo={l.photo ? listingPhotoUrl(l.ref) : null} media={sponsorMedia(l)} mine={l.mine} closed={l.state === "closed"}><Give l={l} /></SponsorCard></li>)}
      </ul>
    </section>
  );
}

/** WCF's donation form, or an email to WCF while the form can't take a sponsorship yet. */
function Give({ l }: { l: Sponsorship }) {
  if (l.state === "funded") return null;   // the card says it is fully sponsored
  if (l.state === "closed") return <p className="hint">This one isn&rsquo;t open for new gifts any more.</p>;
  const again = l.mine > 0 ? "Give again" : "Sponsor";
  if (l.give) {
    return (
      <>
        <p><OutLink href={l.give} className="btn-red" what={`${l.title}: opens WCF's donation form in a new tab`}>{again}{l.mine > 0 ? "" : ` ${l.title}`}</OutLink></p>
        <p className="hint">The donation form shows the code {l.code}, so you know your gift is for this one.</p>
      </>
    );
  }
  const subject = encodeURIComponent(`I'd like to sponsor ${l.title} (${l.code})`);
  return (
    <>
      <p><a className="btn-line" href={`mailto:${CONTACT_EMAIL}?subject=${subject}`}>Email WCF to sponsor {l.title}</a></p>
      <p className="hint">Sponsoring online isn&rsquo;t open yet, so WCF will write back to you.</p>
    </>
  );
}
