import { shortDate, todayEt } from "../../lib/format";
import { REVIEW_DAYS, review, type FeedingBook, type Share } from "../../lib/feeding";
import { Section } from "../Section";
import { Fact, n0, n1, pct } from "./fields";

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
const outOf = (s: Share) => (s.of === 0 ? "Not logged" : `${s.yes} of ${s.of}`);

/** The last 30 days, for a visit to the vet. A day nobody logged is left out, never counted as zero. */
export function FeedingReviewTab({ name, book }: { name: string; book: Pick<FeedingBook, "days"> }) {
  const r = review(book.days, todayEt()), logged = book.days.filter((d) => d.day >= r.from && d.day <= r.to).length;
  const span = `${shortDate(r.from)} to ${shortDate(r.to)}`;
  if (!logged) return <Section id="review" title={`The last ${REVIEW_DAYS} days`}><p className="empty">Nothing logged from {span}.</p></Section>;
  return (
    <>
      <Section id="review" title={`The last ${REVIEW_DAYS} days`}>
        <p><strong>{days(logged)} logged of {REVIEW_DAYS}</strong>, {span}. Days with nothing logged are left out.</p>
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
      </Section>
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
