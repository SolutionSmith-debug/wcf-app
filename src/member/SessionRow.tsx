import type { MemberClass } from "../lib/types";
import { longDay } from "./parts";
import { RateSession } from "./RateSession";

type Session = NonNullable<MemberClass["cohort"]>["sessions"][number];

/** One session on My class: week, topic, date, and what the member can do about it (rate it, once it has ended). */
export function SessionRow({ s }: { s: Session }) {
  const act = s.canRate || s.rating !== null;
  return (
    <li className={`s-${s.when}`}>
      <span className="s-week">Week {s.week}</span>
      <span className="s-title">{s.title ?? `Session ${s.week}`}</span>
      {(s.when === "today" || s.when === "next") && <span className="tag">{s.when === "today" ? "Today" : "Next"}</span>}
      <span className="s-date">{longDay(s.date)}</span>
      {act && (
        <div className="s-actions">
          <RateSession s={s} />
        </div>
      )}
    </li>
  );
}
