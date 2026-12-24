import "../styles/fitness.css";
import { useId, useState } from "react";
import { DayTable } from "../components/LiftViews";
import { ApiError } from "../lib/api";
import { asDay, builtHref, type BuiltWorkout } from "../lib/member-workouts";
import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { Message, useAction } from "./parts";
import { workoutError } from "./workout-error";

const saveError = (e: unknown): string => (e instanceof ApiError && e.code === "same_name" ? "You already have a workout with this name under My workouts." : workoutError(e));

/** A workout somebody built, on their post or message: the plan only. Another reader can save a copy as their own (Seth, Dec 23 2026). */
export function SharedWorkout({ w, mine, canSave }: { w: BuiltWorkout; mine: boolean; canSave: boolean }) {
  const [saved, setSaved] = useState(false);
  const a = useAction(saveError), id = useId();
  return (
    <section className="shared-workout" aria-labelledby={id}>
      <p id={id}><strong>Workout: {w.title}</strong></p>
      <DayTable day={asDay(w)} caption={`The workout ${w.title}`} />
      {!mine && <p className="hint">Made by a member, not checked by WCF. Go at your own pace, and skip anything that hurts.</p>}
      <Message msg={a.msg} />
      {!mine && canSave && !saved && (
        <button type="button" className="btn-line" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.saveWorkout(null, w); setSaved(true); }, "Saved to your workouts. This copy is yours to change.")}>
          {a.busy ? "Saving…" : "Save a copy"}<span className="sr-only">: {w.title}</span>
        </button>
      )}
      {saved && <p><a className="go" href={builtHref(w.title)} onClick={onLink}>Open it in My workouts</a></p>}
    </section>
  );
}
