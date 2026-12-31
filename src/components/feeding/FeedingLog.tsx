import { useState, type FormEvent } from "react";
import { shortDate, todayEt } from "../../lib/format";
import {
  APPETITES, BLANK_DAY, DAY_LIMITS, LOG_BACK_DAYS, MUSCLES, NOTE_MAX, RECOVERIES, STOOLS, dayFlag, dayKcal, dayShare, dayWhy, mealWords, oz, planSums, type DayFlag, type FeedingBook, type FeedingDay,
} from "../../lib/feeding";
import { plusDays } from "../../lib/dog-health";
import { FirstRows } from "../FirstRows";
import { Section } from "../Section";
import type { Edit } from "./FeedingTracker";
import { Day, Num, Pick, Words, YesNo, asTyped, n0, n1, numbersIn, orNull, useForm, yesNo } from "./fields";

const FLAG: Record<DayFlag, string | null> = { today: "Look into this", trend: "Keep an eye on it", part: "Not all filled in", done: null };

/** The daily log: a form for one day, and every day logged, newest first. */
export function FeedingLog({ name, book, edit }: { name: string; book: Pick<FeedingBook, "plan" | "days">; edit: Edit | null }) {
  const today = todayEt(), logged = book.days.some((d) => d.day === today);
  /** The day in the form: "new" is today or another day not logged yet. */
  const [open, setOpen] = useState<string | null>(edit && !logged ? "new" : null);
  const s = book.plan && planSums(book.plan), was = open === "new" ? undefined : book.days.find((d) => d.day === open);
  return (
    <>
      {s && s.mainG !== null && (
        <p className="notice-plain">
          <strong>The plan for a day:</strong> {n0(s.mainG)} grams ({n1(oz(s.mainG))} oz) of {book.plan?.food ?? "the main food"}{s.mealsG!.length > 1 && `. Each meal: ${mealWords(s.mealsG!)}`}{s.rewardsG > 0 && `. Kept back for rewards: ${n0(s.rewardsG)} g`}. Target: {n0(s.target!)} calories.
        </p>
      )}
      {s && s.mainG === null && <p className="notice-plain"><strong>The plan has no amount yet.</strong> The Plan tab says what it needs.</p>}
      {edit && !book.plan && <p className="notice-plain">There&rsquo;s no feeding plan yet. You can log a day now. Once there is a plan, each day also shows how close it came.</p>}
      {edit && (open !== null
        ? <Section id="log-day" title={was ? `Change ${shortDate(was.day)}` : "Log a day"}><DayForm key={open} was={was} days={book.days} edit={edit} onDone={() => setOpen(null)} /></Section>
        : <p className="row-actions feed-open"><button type="button" className="btn-red" onClick={() => setOpen("new")}>{logged ? "Log another day" : "Log today"}</button></p>)}
      <Section id="log-days" title="Days logged" count={book.days.length}>
        {book.days.length === 0 ? <p className="empty">No days logged yet.</p> : (
          <FirstRows rows={book.days} what="days" first={14}>
            {(shown) => <ul className="sent feed-days">{shown.map((d) => <DayRow key={d.day} d={d} name={name} edit={edit} onChange={() => setOpen(d.day)} />)}</ul>}
          </FirstRows>
        )}
        <p className="hint after">If {name} stops eating or drinking, throws up or seems unwell, call your vet. Don&rsquo;t wait for the log.</p>
      </Section>
    </>
  );
}

function DayRow({ d, name, edit, onChange }: { d: FeedingDay; name: string; edit: Edit | null; onChange: () => void }) {
  const [sure, setSure] = useState(false);
  const flag = dayFlag(d), tag = flag && FLAG[flag], why = dayWhy(d), k = dayKcal(d), share = dayShare(d), which = <span className="sr-only">: {shortDate(d.day)}</span>;
  const facts = [
    d.mainG !== null && `${n0(d.mainG)} g of food`, k !== null ? `${n0(k)} calories${share === null || why.some((w) => w.endsWith("of the target")) ? "" : `, ${Math.round(share * 100)}% of the target`}` : d.extraKcal !== null && `${n0(d.extraKcal)} extra calories`,
    d.stool !== null && `stool ${d.stool}`, d.appetite && `appetite ${d.appetite === "None" ? "none" : d.appetite.toLowerCase()}`, d.activityMin !== null && `${d.activityMin} min active`,
  ].filter(Boolean).join(" · ");
  const weighed = [d.weightLb !== null && `Weighed ${n1(d.weightLb)} lb`, d.body !== null && `body condition ${d.body} of 9`, d.muscle && `muscle ${d.muscle.toLowerCase()}`].filter(Boolean).join(", ");
  return (
    <li>
      <p className="sent-head"><strong>{shortDate(d.day)}</strong>{tag && <> <span className={flag === "today" ? "tag tag-miss" : "tag"}>{tag}</span></>}</p>
      {tag && why.length > 0 && <p><strong>{why.join(", ").replace(/^./, (x) => x.toUpperCase())}</strong></p>}
      {facts && <p className="sent-meta">{facts}</p>}
      {weighed && <p className="sent-meta">{weighed}</p>}
      {d.note && <p className="sent-note">{d.note}</p>}
      {edit && !sure && (
        <div className="row-actions">
          <button type="button" className="link-btn" disabled={edit.busy} onClick={onChange}>Change it{which}</button>
          <button type="button" className="link-btn" disabled={edit.busy} onClick={() => setSure(true)}>Take it off{which}</button>
        </div>
      )}
      {edit && sure && (
        <div className="row-actions">
          <p className="hint">This day comes off {name}&rsquo;s log for good.</p>
          <button type="button" className="btn-stop" disabled={edit.busy} onClick={() => void edit.save("day/remove", { day: d.day }, "Taken off.").then(() => setSure(false))}>Yes, take it off</button>
          <button type="button" className="btn-line" disabled={edit.busy} onClick={() => setSure(false)}>Keep it</button>
        </div>
      )}
    </li>
  );
}

function DayForm({ was, days, edit, onDone }: { was?: FeedingDay; days: FeedingDay[]; edit: Edit; onDone: () => void }) {
  const today = todayEt(), f = useForm(asTyped(was ?? { ...BLANK_DAY, day: days.some((d) => d.day === today) ? "" : today }));
  const other = !was && days.some((d) => d.day === f.v.day);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const { n, wrong } = numbersIn(f.v, DAY_LIMITS);
    if (other) wrong.day = "That day is already in the log. Use “Change it” on its line below.";
    if (!f.check(wrong)) return;
    const day = { day: f.v.day, ...n, water: yesNo(f.v.water), appetite: orNull(f.v.appetite), recovery: orNull(f.v.recovery), muscle: orNull(f.v.muscle), note: orNull(f.v.note) };
    if (Object.values(day).filter((x) => x !== null).length < 2) return void f.check({ mainG: "Fill in at least one thing about the day." });
    void edit.save("day", { day }, "Saved.").then((ok) => { if (ok) onDone(); });
  };
  return (
    <form className="stack feed-form" noValidate onSubmit={save}>
      <div className="feed-grid">
        {was ? null : <Day f={f} k="day" label="Day" min={plusDays(today, -LOG_BACK_DAYS)} max={today} />}
        <Num f={f} k="mainG" label="Main food eaten (grams)" />
        <Num f={f} k="extraKcal" label="Extra calories" hint="Treats, toppers and supplements. 0 if none." />
        <Pick f={f} k="appetite" label="Appetite" from={APPETITES} />
        <Pick f={f} k="stool" label="Stool" from={STOOLS.map((w, i) => [String(i + 1), `${i + 1}: ${w.toLowerCase()}`] as const)} />
        <Num f={f} k="activityMin" label="Activity (minutes)" whole />
        <Pick f={f} k="recovery" label="Recovery after activity" from={RECOVERIES} />
        <YesNo f={f} k="water" label="Fresh water all day?" />
      </div>
      <details className="more" open={was ? was.weightLb !== null || was.body !== null || was.muscle !== null : undefined}>
        <summary>Weighed today? Add it here (once a week is enough)</summary>
        <div className="feed-grid">
          <Num f={f} k="weightLb" label="Weight (pounds)" />
          <Pick f={f} k="body" label="Body condition, 1 to 9" from={BODY} />
          <Pick f={f} k="muscle" label="Muscle" from={MUSCLES} />
        </div>
      </details>
      <Words f={f} k="note" label="Note (optional)" hint="About the dog only." max={NOTE_MAX} area />
      {edit.said}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={edit.busy}>{edit.busy ? "Saving…" : "Save the day"}</button>
        <button type="button" className="btn-line" disabled={edit.busy} onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
export const BODY = Array.from({ length: 9 }, (_, i) => [String(i + 1), i === 0 ? "1 (very thin)" : i === 8 ? "9 (very heavy)" : String(i + 1)] as const);
