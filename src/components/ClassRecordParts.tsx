import "../styles/class-records.css";
import { FEELS, feelLabel, happenedTag, nightName, recordHref, recordsHref, toFile, type Feel, type Night, type Stage } from "../lib/class-records";
import { recordErrorText, recordsApi } from "../lib/class-records-api";
import { longDay, shortDate } from "../lib/format";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";
import { Section } from "./Section";

/** How a class went: a square of color, always beside its words. */
export const FeelTag = ({ feel }: { feel: Feel | null }) => (feel ? <span className={`cr-feel cr-${feel}`}>{feelLabel(feel)}</span> : null);
export const FeelKey = () => <p className="cr-key" aria-hidden="true">{FEELS.map((f) => <FeelTag key={f.key} feel={f.key} />)}</p>;

const STAGE: Record<Stage, string> = {
  later: "Not held yet", due: "To file", late: "Late", old: "No record", makeup: "If it was held again", filed: "Attendance to check", counted: "To review", back: "Sent back", done: "Checked and reviewed",
};
export const StageTag = ({ stage }: { stage: Stage }) => <span className={stage === "late" || stage === "back" ? "tag-overdue" : stage === "done" ? "tag cr-done" : "tag"}>{STAGE[stage]}</span>;

const said = (n: Night) => (n.stage === "back" ? "Sent back for a fix" : `${n.stage === "late" ? "Was due" : "Due"} ${longDay(n.due)}`);
/** What is said about one night under its name. */
export const nightFacts = (n: Night): string =>
  [n.sessionId, n.heldOn ? `Held ${shortDate(n.heldOn)}` : n.date && `Planned ${shortDate(n.date)}`, n.happened && n.happened !== "held" && happenedTag(n.happened), n.minutes && `${n.minutes} minutes`].filter(Boolean).join(" · ");

/** On Run a class and on the class dashboard: the records whoever teaches still has to file or fix. */
export function ClassRecordsDue({ cohort }: { cohort: string }) {
  const { data: d, err } = useData(() => recordsApi.board(cohort), cohort, { text: recordErrorText });
  if (err) return <p className="hint">Can&rsquo;t check right now whether a class record is due.</p>;
  if (!d) return null;
  const mine = toFile(d.nights), checks = d.nights.filter((n) => n.stage === "filed" || n.stage === "counted").length;
  return (
    <Section id="records" title="Class records" count={mine.length || undefined} hint="After each class, whoever taught it files what happened. It is due the next weekday.">
      {mine.length > 0 ? (
        <ul className="rows cr-list">
          {mine.map((n) => (
            <li key={`${n.week}-${n.again}`}>
              <span className="cr-main"><strong>{nightName(n)}</strong><span className="row-meta">{said(n)}</span></span>
              {n.stage !== "due" && <StageTag stage={n.stage} />}
              <a className="go" href={recordHref(cohort, n)} onClick={onLink}>{n.stage === "back" ? "Fix the record" : "File the record"}<span className="sr-only"> for {nightName(n)}</span></a>
            </li>
          ))}
        </ul>
      ) : <p>Nothing to file right now.{checks > 0 && ` ${checks === 1 ? "One record is" : `${checks} records are`} waiting to be checked.`}</p>}
      <p><a className="btn-line" href={recordsHref(cohort)} onClick={onLink}>All records for this class</a></p>
    </Section>
  );
}
