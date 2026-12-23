import { onLink } from "../lib/router";
import { OutLink } from "./parts";

/** WCF's donation form. Payments happen there, never in this app. */
const DONATE = "https://warriorschoice.org/donation-information/";

/** Giving, on the home page of someone who isn't in a program. Pages about giving add their links here. */
export function GivingPanel() {
  return (
    <section className="panel" aria-labelledby="giving-h">
      <div className="panel-head"><h2 id="giving-h">Give</h2></div>
      <p>Your gift helps fund service dogs and the Resiliency Program for veterans and first responders.</p>
      <p><OutLink href={DONATE} className="btn-line" what="opens WCF's donation page in a new tab">Donate</OutLink></p>
      <p><a href="/member/giving" onClick={onLink}>See your gifts to WCF</a>, with a PDF of each year for your taxes.</p>
    </section>
  );
}
