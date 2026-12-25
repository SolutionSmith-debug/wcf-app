import { useState } from "react";
import { FundUse } from "../components/FundUse";
import { CONTACT_EMAIL } from "../legal/links";
import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { OutLink, useMemberRead } from "./parts";
import { Filter } from "../components/Filter";

/** The IRS's own search for any charity's public tax returns. */
const IRS_SEARCH = "https://apps.irs.gov/app/eos/";

/**
 * "Where the money goes" (Seth, Dec 23 2026: "a display that shows where the funds go and how we use them"). Only
 * figures WCF has published, with where they come from. While there are none it says so and shows nothing in their place.
 */
export function ImpactPage({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.impact, onEnd);
  const [picked, setPicked] = useState(0);
  const reports = r.data?.reports ?? [];
  const now = reports[picked] ?? reports[0];
  return (
    <>
      <h1>Where the money goes</h1>
      <p className="lede">What WCF spent, and what it paid for.</p>
      {!r.data && !r.problem && <p className="empty">Loading…</p>}
      {r.problem === "down" && (
        <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      )}
      {(r.problem === "off" || (r.data && !now)) && (
        <p className="notice-plain">
          We&rsquo;re getting these figures ready. Until then, WCF&rsquo;s tax returns are public. <OutLink className="go" href={IRS_SEARCH}>Search for Warriors Choice Foundation on the IRS website</OutLink>
        </p>
      )}
      {now && (
        <section className="panel" aria-label={`Spending in ${now.period}`}>
          {reports.length > 1 && (
            <Filter label="Period" wrap>
              {reports.map((x, i) => <button key={x.period + x.starts} type="button" className="chip" aria-pressed={x === now} onClick={() => setPicked(i)}>{x.period}</button>)}
            </Filter>
          )}
          <FundUse r={now} />
        </section>
      )}
      <section className="panel" aria-labelledby="read-h">
        <div className="panel-head"><h2 id="read-h">How to read this</h2></div>
        <p>Every charity sorts what it spends into the same three groups on its yearly tax return, so you can compare one charity with another.</p>
        <p>The figures are for all of WCF&rsquo;s spending, not for one person&rsquo;s gift. Your gift can also go to something in particular. <a className="go" href="/member/sponsor" onClick={onLink}>Sponsor a dog, a program, an event or something WCF needs</a></p>
      </section>
      <p className="hint">Questions about the figures? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </>
  );
}
