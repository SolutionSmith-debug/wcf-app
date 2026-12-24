import { useState } from "react";
import type { MemberClass, Rating } from "../lib/types";
import { memberApi, memberError } from "./api";
import { Message, useAction } from "./parts";

type Session = NonNullable<MemberClass["cohort"]>["sessions"][number];

/** The same five words as the Session Feedback form, so the two can be read together. */
export const RATING_WORDS: Record<Rating, string> = { 1: "Poor", 2: "Fair", 3: "Good", 4: "Very good", 5: "Excellent" };
const RATINGS: Rating[] = [1, 2, 3, 4, 5];

/**
 * One tap: how a session went. Tapping again changes it. Shown from the end of a session for a week after.
 * The rating carries no name (the app sends a one-way key, never the member), which the hint says once per page.
 * asked = the words beside it already ask the question.
 */
export function RateSession({ s, onRated, asked = false }: { s: Session; onRated?: (week: number, rating: Rating) => void; asked?: boolean }) {
  const [mine, setMine] = useState<Rating | null>(s.rating);
  const { busy, msg, run } = useAction(memberError);
  if (!s.canRate) return mine ? <p className="rate-done">You rated this session: {RATING_WORDS[mine]}</p> : null;
  const pick = (r: Rating) => run(async () => {
    await memberApi.rate(s.week, r);
    setMine(r);
    onRated?.(s.week, r);
  }, `Thanks. You rated week ${s.week}: ${RATING_WORDS[r]}.`);
  return (
    <div className="rate">
      <div role="group" aria-label={`How was week ${s.week}?`} className="rate-group">
        {(mine || !asked) && <span className="rate-q" aria-hidden="true">{mine ? "Your rating" : "How was it?"}</span>}
        <div className="rate-btns">
          {RATINGS.map((r) => (
            <button key={r} type="button" className="rate-btn" aria-pressed={mine === r} disabled={busy} onClick={() => pick(r)}>
              {RATING_WORDS[r]}
            </button>
          ))}
        </div>
      </div>
      <Message msg={msg} />
    </div>
  );
}
