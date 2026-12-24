import { useState } from "react";
import { GivingYearView } from "../components/GivingYearView";
import { fullDay } from "../lib/format";
import { GIVING_EMAIL, exact, givingYear, givingYears, historyFile, yearOf, type GivingHistory } from "../lib/giving";
import { memberApi } from "./api";
import { useMemberRead } from "./parts";
import { Filter } from "../components/Filter";

const Mail = () => <a href={`mailto:${GIVING_EMAIL}`}>{GIVING_EMAIL}</a>;

/** "My giving": the signed-in person's own gifts to WCF, one year at a time, and that year as a PDF for their taxes. */
export function GivingPage({ onEnd }: { onEnd: (why: string) => void }) {
  const { data, problem, retry } = useMemberRead(memberApi.giving, onEnd);
  return (
    <>
      <h1>My giving</h1>
      {!data && !problem && <p className="empty">Loading…</p>}
      {problem === "off" && <p className="notice-plain">Your account is ready. Gifts you make to WCF will show here soon.</p>}
      {problem === "down" && (
        <p className="error" role="alert">We can&rsquo;t show your gifts right now. <button type="button" className="link-btn" onClick={retry}>Try again</button></p>
      )}
      {data && data.gifts.length === 0 && (
        <p className="notice-plain">There are no gifts from you on record. When you give, your gift shows here, and you can download each year for your taxes.</p>
      )}
      {data && data.gifts.length > 0 && <Years d={data} />}
      {data && (
        <p className="hint after">
          Event tickets, registrations, fees and shop orders aren&rsquo;t gifts, so they aren&rsquo;t listed. A new gift can take a day or two to show.
          Something missing or wrong? Email <Mail />.
        </p>
      )}
    </>
  );
}

function Years({ d }: { d: GivingHistory }) {
  const years = givingYears(d.gifts);
  const [picked, setPicked] = useState(years[0]);
  const y = givingYear(d.gifts, years.includes(picked) ? picked : years[0]);
  const running = y.year === yearOf(d.today);
  return (
    <>
      {years.length > 1 && (
        <Filter label="Year">
          {years.map((n) => <button key={n} type="button" className="chip" aria-pressed={n === y.year} onClick={() => setPicked(n)}>{n}</button>)}
        </Filter>
      )}
      <section className="panel" aria-labelledby="giving-h">
        <div className="panel-head"><h2 id="giving-h">Your giving in {y.year}</h2></div>
        {(y.full.length > 0 || y.part.length > 0) && <p className="giving-total">{exact(y.total)}</p>}
        {running && <p>So far this year, through {fullDay(d.today)}.</p>}
        {y.part.length > 0 && <p className="hint">The total leaves out the value of what you received in return.</p>}
        <GivingYearView y={y} you />
        <p className="after">
          <a className="btn-red" href={`/api/member/giving/${y.year}.pdf`} download={historyFile(y.year)}>
            Download {y.year}<span className="sr-only"> giving history (PDF)</span>
          </a>
        </p>
        <p className="hint">{running ? "A PDF you can print or keep. The year isn’t over, so download it again in January for your taxes." : "A PDF for your tax records. WCF can’t give tax advice, so ask your tax preparer what applies to you."}</p>
      </section>
    </>
  );
}
