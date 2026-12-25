import { nearest } from "../lib/donor-pages";
import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { FundList, MonthlyGifts } from "./Funds";
import { OutLink, useMemberRead } from "./parts";

/** WCF's donation form. Payments happen there, never in this app. */
const DONATE = "https://warriorschoice.org/donation-information/";

/**
 * Giving, on the home page of someone who isn't in a program: their monthly gift, and what is closest to its goal. If those
 * can't be read, the links still work, so nothing is said about it here.
 */
export function GivingPanel({ onEnd }: { onEnd: (why: string) => void }) {
  const d = useMemberRead(memberApi.sponsor, onEnd).data;
  const near = nearest(d?.listings ?? []).filter((l) => l.goal !== null).slice(0, 3);
  return (
    <>
      {d && <MonthlyGifts d={d} home />}
      <section className="panel" aria-labelledby="giving-h">
        <div className="panel-head"><h2 id="giving-h">Give</h2></div>
        <p>Your gift helps fund service dogs and the Resiliency Program for veterans and first responders.</p>
        <p><OutLink href={DONATE} className="btn-line" what="opens WCF's donation page in a new tab">Donate</OutLink></p>
        {near.length > 0 && <><h3 className="fund-near">Closest to their goals</h3><FundList list={near} home /></>}
        <ul className="give-links">
          <li><a className="go" href="/member/sponsor" onClick={onLink}>Sponsor a dog, a program, an event or something WCF needs</a></li>
          <li><a className="go" href="/member/impact" onClick={onLink}>See where the money goes</a></li>
          <li><a className="go" href="/member/giving" onClick={onLink}>See your gifts to WCF, with a PDF for your taxes</a></li>
        </ul>
      </section>
    </>
  );
}
