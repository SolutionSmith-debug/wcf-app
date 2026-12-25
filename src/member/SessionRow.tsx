import type { MyNight } from "../lib/attendance-types";
import type { CheckWeek } from "../lib/knowledge-types";
import { onLink } from "../lib/router";
import type { MemberClass } from "../lib/types";
import { lessonHref } from "../lib/workbook";
import { NightNote } from "./Attendance";
import { longDay } from "./parts";
import { RateSession } from "./RateSession";

type Session = NonNullable<MemberClass["cohort"]>["sessions"][number];

/**
 * One session on My class: week, topic, date, and what the member can do about it (rate it once it has ended, and
 * take that week's check once it opens). check: that week's check, when the class offers one.
 * night: their own attendance for it, once it has happened and anything was recorded. ask: ask how it was. book: link its week of the workbook.
 */
export function SessionRow({ s, check, night, ask, book }: { s: Session; check?: CheckWeek; night?: MyNight; ask: boolean; book: boolean }) {
  const rate = ask || s.rating !== null;
  const take = !!check && (check.open || check.done);
  const act = rate || take || book;
  return (
    <li className={`s-${s.when}`}>
      <span className="s-week">Week {s.week}</span>
      <span className="s-title">{s.title ?? `Session ${s.week}`}</span>
      {(s.when === "today" || s.when === "next") && <span className="tag">{s.when === "today" ? "Today" : "Next"}</span>}
      <span className="s-date">{longDay(s.date)}</span>
      {night && <NightNote n={night} />}
      {act && (
        <div className="s-actions">
          {rate && <RateSession s={s} />}
          {take && <CheckLink c={check!} />}
          {book && <p className="s-check"><a className="go" href={lessonHref("class", s.week)} onClick={onLink}>Week {s.week} workbook</a></p>}
        </div>
      )}
    </li>
  );
}

/** "Take the Week 3 check", or once done, a way back to its answers. */
function CheckLink({ c }: { c: CheckWeek }) {
  return (
    <p className="s-check">
      <a className="go" href={`/member/checks/${c.week}`} onClick={onLink}>{c.done ? `Week ${c.week} check done: see answers` : `Take the Week ${c.week} check`}</a>
    </p>
  );
}
