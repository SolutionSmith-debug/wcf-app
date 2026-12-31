import { useState } from "react";
import { monthDay, shortDate, todayEt } from "../../lib/format";
import { SPANS, recordFile, review, trend, type FeedingBook, type Share, type Span, type TrendPoint } from "../../lib/feeding";
import { AsTable } from "../charts/parts";
import { LineChart, domainFor, type Place } from "../charts/LineChart";
import { Filter } from "../Filter";
import { Section } from "../Section";
import { Fact, n0, n1, pct } from "./fields";

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
const outOf = (s: Share) => (s.of === 0 ? "Not logged" : `${s.yes} of ${s.of}`);

/**
 * The last 7, 30 or 90 days, for a visit to the vet. A day nobody logged is left out, never counted as zero. record: where the PDF
 * of these days comes from; null = not from here.
 */
export function FeedingReviewTab({ name, book, record }: { name: string; book: Pick<FeedingBook, "plan" | "days">; record: string | null }) {
  const [span, setSpan] = useState<Span>(30), today = todayEt(), r = review(book.days, today, span), between = `${shortDate(r.from)} to ${shortDate(r.to)}`;
  return (
    <>
      <Filter label="Look back">{SPANS.map((n) => <button key={n} type="button" className="chip" aria-pressed={n === span} onClick={() => setSpan(n)}>{n} days</button>)}</Filter>
      <Section id="review" title={`The last ${span} days`}>
        {r.logged === 0 ? <p className="empty">Nothing logged from {between}.</p> : (
          <>
            <p><strong>{days(r.logged)} logged of {span}</strong>, {between}. Days with nothing logged are left out.</p>
            <dl className="facts">
              <Fact label="Calories a day" sub={r.meanShare !== null && `${pct(r.meanShare)} of the target`}>{r.meanKcal === null ? "Not logged" : n0(r.meanKcal)}</Fact>
              <Fact label="Close to the target" sub="Within 10% of it">{outOf(r.onTarget)}</Fact>
              <Fact label="Fresh water all day">{outOf(r.water)}</Fact>
              <Fact label="Formed stool" sub="2 or 3">{outOf(r.stool)}</Fact>
              <Fact label="Normal appetite">{outOf(r.appetite)}</Fact>
              <Fact label="Normal recovery">{outOf(r.recovery)}</Fact>
              <Fact label="Activity a day">{r.meanActivity === null ? "Not logged" : `${n0(r.meanActivity)} min`}</Fact>
              <Fact label="Main food in all" sub={`over ${days(r.fed)}`}>{r.fed === 0 ? "Not logged" : r.mainG >= 1000 ? `${n1(r.mainG / 1000)} kg` : `${n0(r.mainG)} g`}</Fact>
            </dl>
            <p>
              {r.today + r.trend === 0 ? "No day stood out." : <><strong>{r.today > 0 && `${days(r.today)} to look into`}{r.today > 0 && r.trend > 0 && ", "}{r.trend > 0 && `${days(r.trend)} to keep an eye on`}.</strong> The daily log says why, day by day.</>}
            </p>
            <p className="hint">Averages of what was logged. They don&rsquo;t say how {name} is doing: take them to your vet.</p>
          </>
        )}
      </Section>
      {record && (book.plan || r.logged > 0) && (
        <Section id="review-record" title="For a visit to the vet">
          <p>The plan, the log and the weights of the last {span} days on paper. What you pay isn&rsquo;t in it.</p>
          <p className="row-actions"><a className="btn-red" href={`${record}/${recordFile(span)}`} download={recordFile(span)}>Download {name}&rsquo;s record</a></p>
        </Section>
      )}
      <Trends points={trend(book.days, today, span)} name={name} goal={book.plan?.goalLb ?? null} />
      <Section id="review-weight" title="Weigh-ins" count={r.weighIns.length}>
        {r.weighIns.length === 0 ? <p className="empty">None in these days. Add one from the daily log, about once a week.</p> : (
          <table className="dtable">
            <thead><tr><th scope="col">Day</th><th scope="col">Weight</th><th scope="col">Since the one before</th><th scope="col">Body condition</th><th scope="col">Muscle</th></tr></thead>
            <tbody>
              {[...r.weighIns].reverse().map((w) => (
                <tr key={w.day}>
                  <td data-label="Day">{shortDate(w.day)}</td><td data-label="Weight"><strong>{n1(w.weightLb)} lb</strong></td>
                  <td data-label="Since the one before">{w.change === null ? "First in these days" : w.change === 0 ? "The same" : `${n1(Math.abs(w.change) * 100)}% ${w.change > 0 ? "up" : "down"}`}</td>
                  <td data-label="Body condition">{w.body === null ? "Not filled in" : `${w.body} of 9`}</td><td data-label="Muscle">{w.muscle ?? "Not filled in"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </>
  );
}

/** Two lines over the same days: how close each day came to its target, and the weight. One dot says nothing, so a line needs two. */
function Trends({ points, name, goal }: { points: TrendPoint[]; name: string; goal: number | null }) {
  const n = points.length, every = n > 14 ? 5 : n > 8 ? 2 : 1, long = (p: TrendPoint) => (p.from === p.to ? monthDay(p.from) : `${monthDay(p.from)} to ${monthDay(p.to)}`);
  const places: Place[] = points.map((p, i) => ({ key: p.to, long: long(p), short: (n - 1 - i) % every ? "" : monthDay(p.to), tiny: (n - 1 - i) % (every * 2) ? "" : monthDay(p.to) }));
  const fed = points.filter((p) => p.share !== null), weighed = points.filter((p) => p.weightLb !== null), weeks = points.some((p) => p.from !== p.to);
  const shares = fed.map((p) => p.share! * 100), pounds = weighed.map((p) => p.weightLb!), flat = (v: number) => points.map(() => v);
  if (fed.length < 2 && weighed.length < 2) return null;
  return (
    <Section id="review-trend" title="Over time" hint={weeks ? "Each dot is a week: its average, and its last weigh-in." : "Each dot is a day."}>
      {fed.length > 1 && (
        <div className="feed-chart">
          <h3 className="feed-h">Calories, as a share of the day&rsquo;s target</h3>
          <ul className="line-key"><li><i />Eaten</li><li><i className="dashed" />The target</li><li><i className="behind" />10% either side</li></ul>
          <LineChart places={places} drawKey={`k${n}`} domain={domainFor([...shares, 90, 110], { least: 5 })} format={(x) => `${n0(x)}%`} band={["low", "high"]}
            series={[
              { key: "eaten", name: "Eaten", look: "main", values: points.map((p) => (p.share === null ? null : p.share * 100)) },
              { key: "target", name: "The target", look: "dashed", values: flat(100) }, { key: "low", name: "10% under", look: "back", values: flat(90) }, { key: "high", name: "10% over", look: "back", values: flat(110) },
            ]}
            summary={`${name}’s calories against the target: from ${n0(Math.min(...shares))}% to ${n0(Math.max(...shares))}%, last ${n0(shares[shares.length - 1])}%.`}
            tip={(i) => <span>{points[i].share === null ? "Not logged" : `${n0(points[i].share! * 100)}% of the target`}</span>} />
          <AsTable caption="Calories against the target" head={[weeks ? "Week" : "Day", "Share of the target", ...(weeks ? ["Days counted"] : [])]} rows={fed.map((p) => ({ key: p.to, cells: [long(p), `${n0(p.share! * 100)}%`, ...(weeks ? [p.counted] : [])] }))} />
        </div>
      )}
      {weighed.length > 1 && (
        <div className="feed-chart">
          <h3 className="feed-h">Weight in pounds</h3>
          {goal !== null && <ul className="line-key"><li><i />Weight</li><li><i className="dashed" />Goal weight</li></ul>}
          <LineChart places={places} drawKey={`w${n}`} domain={domainFor([...pounds, ...(goal === null ? [] : [goal])])} format={n1}
            series={[{ key: "weight", name: "Weight", look: "main", values: points.map((p) => p.weightLb) }, ...(goal === null ? [] : [{ key: "goal", name: "Goal weight", look: "dashed" as const, values: flat(goal) }])]}
            summary={`${name}’s weight: from ${n1(pounds[0])} to ${n1(pounds[pounds.length - 1])} pounds.`} tip={(i) => <span>{points[i].weightLb === null ? "Not weighed" : `${n1(points[i].weightLb!)} lb`}</span>} />
          <AsTable caption="Weight" head={[weeks ? "Week" : "Day", "Weight"]} rows={weighed.map((p) => ({ key: p.to, cells: [long(p), `${n1(p.weightLb!)} lb`] }))} />
        </div>
      )}
    </Section>
  );
}
