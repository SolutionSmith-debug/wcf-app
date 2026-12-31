import { useRef, useState, type FormEvent } from "react";
import { shortDate, todayEt } from "../../lib/format";
import {
  APPETITES, BLANK_DAY, BLANK_ENTRY, DAY_LIMITS, ENTRY_LIMITS, FOOD_MAX, LOG_BACK_DAYS, MUSCLES, NOTE_MAX, RECOVERIES, STOOLS, bookSums, dayFlag, dayKcal, dayShare, dayWhy, mealWords, nextMeal, oz,
  type DayFlag, type Entry, type FeedingBook, type FeedingDay, type PlanSums,
} from "../../lib/feeding";
import type { FoodItem } from "../../lib/dog-foods";
import { plusDays } from "../../lib/dog-health";
import { clock } from "../../lib/training-weather";
import { FirstRows } from "../FirstRows";
import { LinkCaution } from "../LinkCaution";
import { Section } from "../Section";
import type { Edit } from "./FeedingTracker";
import { BODY, Day, Num, OneOf, Pick, Time, Words, YesNo, asTyped, clockNow, n0, n1, numbersIn, orNull, useForm, yesNo } from "./fields";

const FLAG: Record<DayFlag, string | null> = { today: "Look into this", trend: "Keep an eye on it", part: "Not all filled in", done: null };
const cap = (x: string) => x.replace(/^./, (c) => c.toUpperCase());

/** What the form at the top is for: one feeding, a whole day, or changing a day already logged. */
type Open = { what: "feeding"; day?: string } | { what: "day"; day?: string } | null;

/** The daily log: each feeding as it happens or a day at once, and every day logged, newest first. */
export function FeedingLog({ name, book, foods, edit }: { name: string; book: Pick<FeedingBook, "plan" | "review" | "days">; foods: FoodItem[]; edit: Edit | null }) {
  const today = todayEt(), [open, setOpen] = useState<Open>(null);
  const s = bookSums(book, foods), was = open?.what === "day" ? book.days.find((d) => d.day === open.day) : undefined, now = book.days.find((d) => d.day === today);
  // A day that is one for the vet says so at the top while it is still today or yesterday.
  const urgent = book.days.filter((d) => d.day >= plusDays(today, -1) && dayFlag(d) === "today");
  const done = () => setOpen(null);
  return (
    <>
      {urgent.length > 0 && <p className="notice-plain feed-urgent"><strong>Call {name}&rsquo;s vet about {urgent[0].day === today ? "today" : "yesterday"}: {dayWhy(urgent[0]).join(", ")}.</strong> The log can&rsquo;t say what is wrong. A vet can.</p>}
      {s && <PlanLine s={s} book={book} logged={now} />}
      {edit && !book.plan && <p className="notice-plain">There&rsquo;s no feeding plan yet. You can log now. Once there is a plan, each day also shows how close it came.</p>}
      {edit && open?.what === "feeding" && <Section id="log-feeding" title="Add a feeding"><EntryForm days={book.days} first={open.day ?? today} edit={edit} onDone={done} /></Section>}
      {edit && open?.what === "day" && <Section id="log-day" title={was ? `Change ${shortDate(was.day)}` : "Log a day"}><DayForm key={open.day ?? "new"} was={was} days={book.days} edit={edit} onDone={done} /></Section>}
      {edit && open === null && (
        <div className="row-actions feed-open">
          <button type="button" className="btn-red" onClick={() => setOpen({ what: "feeding" })}>Add a feeding</button>
          {now ? <button type="button" className="btn-line" onClick={() => setOpen({ what: "day", day: today })}>{now.entries.length ? "How did today go?" : "Change today"}</button>
            : <button type="button" className="btn-line" onClick={() => setOpen({ what: "day" })}>Log today at once</button>}
          {now && <button type="button" className="btn-line" onClick={() => setOpen({ what: "day" })}>Log another day</button>}
        </div>
      )}
      {edit && open === null && edit.said}
      <Section id="log-days" title="Days logged" count={book.days.length}>
        {book.days.length === 0 ? <p className="empty">No days logged yet.</p> : (
          <FirstRows rows={book.days} what="days" first={14}>
            {(shown) => <ul className="sent feed-days">{shown.map((d) => <DayRow key={d.day} d={d} name={name} edit={edit} onChange={() => setOpen({ what: "day", day: d.day })} onAdd={() => setOpen({ what: "feeding", day: d.day })} />)}</ul>}
          </FirstRows>
        )}
        <p className="hint after">If {name} stops eating or drinking, throws up or seems unwell, call your vet. Don&rsquo;t wait for the log.</p>
      </Section>
    </>
  );
}

/** What the plan says for a day and when the next meal is, or that there is nothing to go by. */
function PlanLine({ s, book, logged }: { s: PlanSums; book: Pick<FeedingBook, "plan">; logged?: FeedingDay }) {
  if (s.state === "food_recalled") return <p className="notice-plain feed-urgent"><strong>This food was recalled. Don&rsquo;t feed it.</strong> Call your vet about what to feed now. The Plan tab says more.</p>;
  if (s.mainG === null) return <p className="notice-plain"><strong>{s.state === "on_hold" ? "WCF put the plan on hold." : "The plan has no amount yet."}</strong> The Plan tab says {s.state === "on_hold" ? "why" : "what it needs"}.</p>;
  const next = nextMeal(book.plan!, clockNow()), given = logged?.entries.length ? logged.mainG ?? 0 : null;
  return (
    <div className="notice-plain">
      <p><strong>The plan for a day:</strong> {n0(s.mainG)} grams ({n1(oz(s.mainG))} oz) of {book.plan?.food ?? "the main food"}{s.mealsG!.length > 1 && `. Each meal: ${mealWords(s.mealsG!)}`}{s.rewardsG > 0 && `. Kept back for rewards: ${n0(s.rewardsG)} g`}. Target: {n0(s.target!)} calories.</p>
      {next && <p><strong>Next meal:</strong> {next.tomorrow && "tomorrow at "}{clock(next.at)}{s.mealsG![next.n] !== undefined && `, ${n0(s.mealsG![next.n])} g`}.</p>}
      {given !== null && <p><strong>Logged today so far:</strong> {n0(given)} of {n0(s.mainG)} g of the main food.</p>}
    </div>
  );
}

function DayRow({ d, name, edit, onChange, onAdd }: { d: FeedingDay; name: string; edit: Edit | null; onChange: () => void; onAdd: () => void }) {
  const [sure, setSure] = useState(false);
  const flag = dayFlag(d), tag = flag && FLAG[flag], why = dayWhy(d), k = dayKcal(d), share = dayShare(d), which = <span className="sr-only">: {shortDate(d.day)}</span>;
  const facts = [
    d.mainG !== null && `${n0(d.mainG)} g of food`, k !== null ? `${n0(k)} calories${share === null || why.some((w) => w.endsWith("of the target")) ? "" : `, ${Math.round(share * 100)}% of the target`}` : d.extraKcal !== null && `${n0(d.extraKcal)} extra calories`,
    d.stool !== null && `stool ${d.stool}`, d.appetite && `appetite ${d.appetite === "None" ? "none" : d.appetite.toLowerCase()}`, d.activityMin !== null && `${d.activityMin} min active`,
  ].filter(Boolean).join(" · ");
  const weighed = [d.weightLb !== null && `Weighed ${n1(d.weightLb)} lb`, d.body !== null && `body condition ${d.body} of 9`, d.muscle && `muscle ${d.muscle.toLowerCase()}`].filter(Boolean).join(", ");
  return (
    <li>
      <p className="sent-head"><strong>{shortDate(d.day)}</strong>{tag && <> <span className={flag === "today" ? "tag tag-miss" : "tag"}>{d.open && flag === "part" ? "Still being logged" : tag}</span></>}</p>
      {tag && why.length > 0 && <p><strong>{cap(why.join(", "))}</strong></p>}
      {facts && <p className="sent-meta">{facts}</p>}
      {weighed && <p className="sent-meta">{weighed}</p>}
      {d.note && <p className="sent-note">{d.note}</p>}
      {!edit && <LinkCaution text={[d.note, ...d.entries.map((e) => e.name)].join("\n")} staff />}
      {d.entries.length > 0 && (
        <details className="more" open={d.open || undefined}>
          <summary>{d.entries.length === 1 ? "One feeding" : `${d.entries.length} feedings`}{which}</summary>
          <ul className="feed-entries">{d.entries.map((e) => <EntryRow key={e.key} e={e} day={d.day} edit={edit} />)}</ul>
        </details>
      )}
      {edit && !sure && (
        <div className="row-actions">
          {d.open && <button type="button" className="btn-line" disabled={edit.busy} onClick={() => void edit.save("done", { day: d.day, done: true }, "Saved. That’s the whole day.")}>That&rsquo;s everything{which}</button>}
          {d.entries.length > 0 && <button type="button" className="link-btn" disabled={edit.busy} onClick={onAdd}>Add a feeding{which}</button>}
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
function EntryRow({ e, day, edit }: { e: Entry; day: string; edit: Edit | null }) {
  const what = e.kind === "main" ? `${n0(e.grams!)} g of ${e.name ?? "the main food"}` : `${e.name ?? "Something else"}, ${n0(e.kcal!)} calories`;
  return (
    <li>
      <span><strong>{clock(e.at)}</strong> {what}{e.left !== null && e.left > 0 && `, ${n0(e.left)} g left`}</span>
      {edit && <button type="button" className="link-btn" disabled={edit.busy} onClick={() => void edit.save("entry/remove", { day, key: e.key }, "Taken off.")}>Remove<span className="sr-only">: {clock(e.at)}, {what}</span></button>}
    </li>
  );
}

/** One feeding. The same words sent again after a lost answer carry the same key, so they never count twice. */
function EntryForm({ days, first, edit, onDone }: { days: FeedingDay[]; first: string; edit: Edit; onDone: () => void }) {
  const today = todayEt(), sent = useRef({ same: "", key: "" }), f = useForm({ ...asTyped(BLANK_ENTRY), day: first, at: first === today ? clockNow() : "" }), main = f.v.kind === "main";
  const day = days.find((d) => d.day === f.v.day), whole = day && !day.entries.length && (day.mainG !== null || day.extraKcal !== null);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const { n, wrong } = numbersIn(main ? { ...f.v, kcal: "" } : { ...f.v, grams: "", left: "" }, ENTRY_LIMITS);
    if (!f.v.day) wrong.day = "Pick the day.";
    else if (whole) wrong.day = "That day is already logged as a whole. Use “Change it” on its line below.";
    if (!f.v.at) wrong.at = "Fill in the time.";
    if (main && n.grams === null && !wrong.grams) wrong.grams = "Type how much was eaten. 0 if nothing was.";
    if (!main && n.kcal === null && !wrong.kcal) wrong.kcal = "Type its calories. 0 if it has none.";
    if (!f.check(wrong)) return;
    const entry: Omit<Entry, "key"> = { at: f.v.at, kind: main ? "main" : "extra", name: main ? null : orNull(f.v.name), ...n }, same = JSON.stringify([f.v.day, entry]);
    if (sent.current.same !== same) sent.current = { same, key: crypto.randomUUID() };
    void edit.save("entry", { day: f.v.day, entry: { ...entry, key: sent.current.key } }, "Feeding added.").then((ok) => { if (ok) onDone(); });
  };
  return (
    <form className="stack feed-form" noValidate onSubmit={save}>
      <OneOf f={f} k="kind" label="What was it?" from={[["main", "The main food"], ["extra", "Something else"]] as const} />
      <div className="feed-grid">
        <Day f={f} k="day" label="Day" min={plusDays(today, -LOG_BACK_DAYS)} max={today} />
        <Time f={f} k="at" label="Time" />
        {main ? (
          <>
            <Num f={f} k="grams" label="Eaten (grams)" hint="What went down, not what went in the bowl." />
            <Num f={f} k="left" label="Left in the bowl (grams, optional)" />
          </>
        ) : (
          <>
            <Words f={f} k="name" label="What" hint="A treat, topper or supplement." max={FOOD_MAX} />
            <Num f={f} k="kcal" label="Its calories" />
          </>
        )}
      </div>
      {edit.said}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={edit.busy}>{edit.busy ? "Saving…" : "Save the feeding"}</button>
        <button type="button" className="btn-line" disabled={edit.busy} onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function DayForm({ was, days, edit, onDone }: { was?: FeedingDay; days: FeedingDay[]; edit: Edit; onDone: () => void }) {
  const today = todayEt(), f = useForm(asTyped(was ?? { ...BLANK_DAY, day: days.some((d) => d.day === today) ? "" : today }));
  const other = !was && days.some((d) => d.day === f.v.day), byMeal = (was?.entries.length ?? 0) > 0;
  const save = (e: FormEvent) => {
    e.preventDefault();
    const { n, wrong } = numbersIn(f.v, DAY_LIMITS);
    if (other) wrong.day = "That day is already in the log. Use “Change it” on its line below.";
    if (!f.check(wrong)) return;
    const day = { day: f.v.day, ...n, ...(byMeal && { mainG: null, extraKcal: null }), water: yesNo(f.v.water), appetite: orNull(f.v.appetite), recovery: orNull(f.v.recovery), muscle: orNull(f.v.muscle), note: orNull(f.v.note) };
    if (Object.values(day).filter((x) => x !== null).length < 2) return void f.check({ [byMeal ? "appetite" : "mainG"]: "Fill in at least one thing about the day." });
    void edit.save("day", { day }, "Saved.").then((ok) => { if (ok) onDone(); });
  };
  return (
    <form className="stack feed-form" noValidate onSubmit={save}>
      {byMeal && <p className="hint">What was eaten comes from the feedings logged that day.</p>}
      <div className="feed-grid">
        {was ? null : <Day f={f} k="day" label="Day" min={plusDays(today, -LOG_BACK_DAYS)} max={today} />}
        {!byMeal && <Num f={f} k="mainG" label="Main food eaten (grams)" />}
        {!byMeal && <Num f={f} k="extraKcal" label="Extra calories" hint="Treats, toppers and supplements. 0 if none." />}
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
