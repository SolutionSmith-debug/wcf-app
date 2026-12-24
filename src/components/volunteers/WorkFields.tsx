import { useId } from "react";
import { HOURS_BACK_DAYS, STAFF_BACK_DAYS, WORK_DETAILS_MAX, WORK_KINDS, WORK_PLACES, checkEntry, type EntryProblem, type WorkEntry } from "../../lib/volunteer-hours";
import { addDays } from "../../lib/format";

/** One entry as it stands in the form: hours still as typed, and nothing picked yet is "". */
export interface WorkDraft { day: string; hours: string; kind: string; place: string; details: string }
export const emptyWork = (today: string): WorkDraft => ({ day: today, hours: "", kind: "", place: "", details: "" });
export const draftOf = (e: WorkEntry): WorkDraft => ({ ...e, hours: String(e.hours) });
export const readWork = (d: WorkDraft, back = HOURS_BACK_DAYS): WorkEntry | EntryProblem => checkEntry({ ...d, hours: d.hours.trim() === "" ? null : Number(d.hours) }, back);

const FIELD: Record<EntryProblem, keyof WorkDraft> = { bad_day: "day", bad_hours: "hours", bad_kind: "kind", bad_place: "place", bad_details: "details" };

/** What work outside an event was: the same questions for a volunteer and for staff. problem marks the field to fix. */
export function WorkFields({ value: v, today, problem, onChange, you = false }: { value: WorkDraft; today: string; problem: EntryProblem | null; onChange: (v: WorkDraft) => void; you?: boolean }) {
  const id = useId();
  const bad = (k: keyof WorkDraft) => (problem && FIELD[problem] === k ? true : undefined);
  const set = (k: keyof WorkDraft) => (e: { target: { value: string } }) => onChange({ ...v, [k]: e.target.value });
  return (
    <div className="work-fields">
      <div className="field">
        <label htmlFor={`${id}-kind`}>Kind of work</label>
        <select id={`${id}-kind`} value={v.kind} aria-invalid={bad("kind")} onChange={set("kind")}>
          <option value="">Pick one</option>
          {WORK_KINDS.map((k) => <option key={k}>{k}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${id}-place`}>Where</label>
        <select id={`${id}-place`} value={v.place} aria-invalid={bad("place")} onChange={set("place")}>
          <option value="">Pick one</option>
          {WORK_PLACES.map((k) => <option key={k} value={k}>{!you && k === "My workplace" ? "Their workplace" : k}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${id}-day`}>Day</label>
        <input id={`${id}-day`} type="date" value={v.day} min={addDays(today, you ? -HOURS_BACK_DAYS : -STAFF_BACK_DAYS)} max={today} aria-invalid={bad("day")} onChange={set("day")} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-hours`}>Hours</label>
        <input id={`${id}-hours`} type="number" inputMode="decimal" min={0.25} max={24} step={0.25} value={v.hours} aria-invalid={bad("hours")} aria-describedby={`${id}-hours-h`} onChange={set("hours")} />
        <span className="hint" id={`${id}-hours-h`}>In quarter hours. Two and a half hours is 2.5.</span>
      </div>
      <div className="field work-details">
        <label htmlFor={`${id}-details`}>{you ? "What did you do?" : "What they did"}</label>
        <textarea id={`${id}-details`} rows={2} maxLength={WORK_DETAILS_MAX} value={v.details} aria-invalid={bad("details")} aria-describedby={`${id}-details-h`} onChange={set("details")} />
        <span className="hint" id={`${id}-details-h`}>This is printed on the certificate. Leave out other people&rsquo;s names and anything about anyone&rsquo;s health.</span>
      </div>
    </div>
  );
}
