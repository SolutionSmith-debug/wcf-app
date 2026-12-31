import { useState, type FormEvent, type ReactNode } from "react";
import { shortDate, todayEt } from "../../lib/format";
import { plusDays } from "../../lib/dog-health";
import {
  BLANK_PLAN, EXTRAS_SHARE, FOOD_MAX, LB_PER_KG, LOG_BACK_DAYS, MUSCLES, NOT_ADVICE, PLAN_LIMITS, SCALE_FACTORS, SCALE_WEIGHTS, STAGES, SUPPLEMENT_MAX, VET_MAX, batchSums, oz, planSums, restingKcal,
  type FeedingBook, type FeedingPlan, type PlanSums,
} from "../../lib/feeding";
import { Section } from "../Section";
import { BODY } from "./FeedingLog";
import type { Edit } from "./FeedingTracker";
import { Day, Fact, Num, Pick, Words, YesNo, asTyped, kcal, n0, n1, numbersIn, orNull, pct, useForm, yesNo, type Typed } from "./fields";

/** The plan now, what it was worked out from, a scale of weights, a batch cooked at home, and the plans before it. */
export function FeedingPlanTab({ name, book, edit }: { name: string; book: Pick<FeedingBook, "plan" | "earlier">; edit: Edit | null }) {
  const { plan } = book;
  /** new = from a new day on, and this one stays under Earlier plans. */
  const [open, setOpen] = useState<"fix" | "new" | null>(plan || !edit ? null : "new");
  const s = plan && planSums(plan);
  return (
    <>
      {open !== null && edit ? (
        <Section id="plan" title={open === "fix" ? "Fix this plan" : plan ? "New plan" : `${name}’s first plan`}><PlanForm was={plan} fix={open === "fix"} edit={edit} onDone={() => setOpen(null)} first={!plan} /></Section>
      ) : plan && s ? (
        <Section id="plan" title={`Plan since ${shortDate(plan.startsOn)}`}>
          <Result p={plan} s={s} />
          {edit && (
            <div className="row-actions">
              <button type="button" className="btn-red" onClick={() => setOpen("new")}>Start a new plan</button>
              <button type="button" className="btn-line" onClick={() => setOpen("fix")}>Fix this plan</button>
            </div>
          )}
          <h3 className="feed-h">Worked out from</h3>
          <From p={plan} s={s} />
        </Section>
      ) : <p className="empty">No feeding plan yet.</p>}
      {plan && s && open === null && <Scale kcalKg={plan.foodKcalKg} />}
      {plan && s && open === null && <Batch mainKcal={s.mainKcal} />}
      {book.earlier.length > 0 && open === null && (
        <Section id="plan-before" title="Earlier plans" count={book.earlier.length} fold={`The last one started ${shortDate(book.earlier[0].startsOn)}.`}>
          <table className="dtable">
            <thead><tr><th scope="col">From</th><th scope="col">Main food</th><th scope="col">Calories a day</th><th scope="col">Grams a day</th></tr></thead>
            <tbody>{book.earlier.map((e) => <tr key={e.startsOn}><td data-label="From">{shortDate(e.startsOn)}</td><td data-label="Main food">{e.food ?? "Not filled in"}</td><td data-label="Calories a day">{e.kcal === null ? "Not worked out" : n0(e.kcal)}</td><td data-label="Grams a day">{e.mainG === null ? "Not worked out" : n0(e.mainG)}</td></tr>)}</tbody>
          </table>
        </Section>
      )}
    </>
  );
}

// ── what it works out to ─────────────────────────────────────────────────────

/** What is still missing, in the words of the form. */
function missing(p: FeedingPlan): string[] {
  return [
    p.stage === null && "life stage", p.weightLb === null && "weight", p.vetKcal === null && p.factor === null && "energy factor, or your vet’s calories", p.foodKcalKg === null && "the main food’s calories in a kilogram", p.meals === null && "meals a day",
  ].filter((x): x is string => typeof x === "string");
}
function said(p: FeedingPlan, s: PlanSums): string {
  switch (s.state) {
    case "incomplete": return `Still to fill in: ${missing(p).join(", ")}.`;
    case "treats": return "Training food needs its calories in a kilogram, and whether it comes out of the main food. Until then the amounts can’t be worked out.";
    case "extras_over": return "The extras alone reach the whole day’s calories. Check the numbers.";
    case "extras_share": return `Extras are ${pct(s.share)} of the day. From ${EXTRAS_SHARE * 100}% on, ask your vet if the food still balances.`;
    case "special": return "At this life stage, have your vet look at the plan before you use it.";
    case "ready": return "Everything needed is filled in.";
  }
}
function Result({ p, s }: { p: FeedingPlan; s: PlanSums }) {
  return (
    <div className="feed-result">
      <dl className="facts">
        <Fact label="Calories a day">{s.target === null ? "Not yet" : n0(s.target)}</Fact>
        <Fact label="Main food a day" sub={s.mainG !== null && `${n1(oz(s.mainG))} oz`}>{s.mainG === null ? "Not yet" : `${n0(s.mainG)} g`}</Fact>
        <Fact label="Each meal" sub={s.mealG !== null && `${n1(oz(s.mealG))} oz, ${p.meals} a day`}>{s.mealG === null ? "Not yet" : `${n0(s.mealG)} g`}</Fact>
        <Fact label="Extras" sub={s.share !== null && `${pct(s.share)} of the day`}>{s.extras === null ? "None" : `${n0(s.extras)} cal`}</Fact>
      </dl>
      <p className={s.state === "ready" ? undefined : "notice-plain"}><strong>{said(p, s)}</strong></p>
      <p className="hint">{NOT_ADVICE}</p>
    </div>
  );
}

const yes = (x: boolean | null, a: string, b: string) => (x === null ? "" : x ? a : b);
function From({ p, s }: { p: FeedingPlan; s: PlanSums }) {
  const lb = (n: number) => `${n1(n)} lb (${n1(n / LB_PER_KG)} kg)`;
  const treat = (g: number | null, k: number | null, inMain: boolean | null) => (g === null ? null : `${n0(g)} g${k === null ? "" : `, ${n0(k)} calories a kilogram`}${yes(inMain, ", out of the main food", ", on top of the main food")}`);
  const rows: [string, ReactNode][] = [
    ["Life stage", p.stage], ["Weight", p.weightLb !== null && lb(p.weightLb)], ["Goal weight", p.goalLb !== null && lb(p.goalLb)], ["Weight your vet said to use", p.vetWeightLb !== null && lb(p.vetWeightLb)],
    ["Body condition", p.body !== null && `${p.body} of 9`], ["Muscle", p.muscle], ["Calories at rest", s.resting !== null && n0(s.resting)],
    ["Energy factor", p.factor !== null && (p.vetKcal === null ? p.factor : `${p.factor} (not used: your vet gave a number)`)], ["Calories a day from your vet", p.vetKcal !== null && n0(p.vetKcal)],
    ["Main food", p.food], ["Its calories in a kilogram", p.foodKcalKg !== null && n0(p.foodKcalKg)], ["Meals a day", p.meals],
    ["Supplements and toppers", p.supplement], ["Their calories", p.supplementKcal !== null && n0(p.supplementKcal)],
    ["Training food 1", treat(p.treatOneG, p.treatOneKcalKg, p.treatOneInMain)], ["Training food 2", treat(p.treatTwoG, p.treatTwoKcalKg, p.treatTwoInMain)], ["Other reward calories", p.rewardKcal !== null && n0(p.rewardKcal)],
    ["The other food instead", s.otherG !== null && `${n0(s.otherG)} g a day in place of the main food (${n0(p.otherKcalKg!)} calories a kilogram)`], ["What your vet said", p.vet],
  ];
  return <dl className="dog-facts">{rows.filter(([, v]) => v !== null && v !== false && v !== "").map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl>;
}

// ── the form ─────────────────────────────────────────────────────────────────

function read(v: Typed): { p: FeedingPlan; wrong: Typed } {
  const { n, wrong } = numbersIn(v, PLAN_LIMITS);
  return {
    p: {
      ...n, startsOn: orNull(v.startsOn), stage: orNull(v.stage) as FeedingPlan["stage"], muscle: orNull(v.muscle) as FeedingPlan["muscle"], food: orNull(v.food), supplement: orNull(v.supplement), vet: orNull(v.vet),
      treatOneInMain: yesNo(v.treatOneInMain), treatTwoInMain: yesNo(v.treatTwoInMain),
    },
    wrong,
  };
}

function PlanForm({ was, fix, first, edit, onDone }: { was: FeedingPlan | null; fix: boolean; first: boolean; edit: Edit; onDone: () => void }) {
  const today = todayEt(), f = useForm(asTyped({ ...(was ?? BLANK_PLAN), startsOn: fix ? was?.startsOn : today }));
  const { p, wrong } = read(f.v), s = planSums(p), extra = was !== null && [was.supplementKcal, was.supplement, was.treatOneG, was.treatTwoG, was.rewardKcal].some((x) => x !== null);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (p.startsOn === null) wrong.startsOn = "Pick the day this plan starts.";
    if (p.weightLb === null && !wrong.weightLb) wrong.weightLb = "Type the dog’s weight. The rest can wait.";
    if (f.check(wrong)) void edit.save("plan", { plan: p }, "Plan saved.").then((ok) => { if (ok) onDone(); });
  };
  const treat = (one: "treatOne" | "treatTwo", n: number) => (
    <fieldset className="feed-part">
      <legend>Training food {n}</legend>
      <div className="feed-grid">
        <Num f={f} k={`${one}G`} label="Grams a day" />
        <Num f={f} k={`${one}KcalKg`} label="Calories in a kilogram" />
        <YesNo f={f} k={`${one}InMain`} label="Where does it come from?" yes="Out of the main food" no="On top of it" />
      </div>
    </fieldset>
  );
  return (
    <form className="stack feed-form" noValidate onSubmit={save}>
      {!first && <p className="hint">{fix ? "This puts right the plan that is running. Days logged since it started are held against the new numbers." : "The plan until now stays under Earlier plans."}</p>}
      <fieldset className="feed-part">
        <legend>The dog</legend>
        <div className="feed-grid">
          {fix ? null : <Day f={f} k="startsOn" label="Plan starts" min={plusDays(today, -LOG_BACK_DAYS)} max={today} />}
          <Pick f={f} k="stage" label="Life stage" from={STAGES} />
          <Num f={f} k="weightLb" label="Weight (pounds)" />
          <Num f={f} k="goalLb" label="Goal weight (pounds, optional)" />
          <Pick f={f} k="body" label="Body condition, 1 to 9" from={BODY} />
          <Pick f={f} k="muscle" label="Muscle" from={MUSCLES} />
        </div>
      </fieldset>
      <fieldset className="feed-part">
        <legend>Energy</legend>
        <p className="hint">Calories at rest times the energy factor makes the day&rsquo;s calories. A number from your vet is used in place of both.</p>
        <div className="feed-grid">
          <Num f={f} k="factor" label="Energy factor" hint="From your vet or WCF’s handbook." />
          <Num f={f} k="vetKcal" label="Calories a day from your vet (optional)" />
          <Num f={f} k="vetWeightLb" label="Weight your vet said to use (optional)" />
        </div>
      </fieldset>
      <fieldset className="feed-part">
        <legend>Main food</legend>
        <div className="feed-grid">
          <Words f={f} k="food" label="Name of the food" max={FOOD_MAX} />
          <Num f={f} k="foodKcalKg" label="Calories in a kilogram" hint="On the label as kcal/kg." />
          <Num f={f} k="meals" label="Meals a day" whole />
        </div>
      </fieldset>
      <details className="more" open={extra || undefined}>
        <summary>Supplements, toppers, training food and rewards</summary>
        <div className="feed-grid">
          <Words f={f} k="supplement" label="Supplements and toppers" hint="What, and how much." max={SUPPLEMENT_MAX} />
          <Num f={f} k="supplementKcal" label="Their calories a day" />
          <Num f={f} k="rewardKcal" label="Other reward calories a day" />
        </div>
        {treat("treatOne", 1)}
        {treat("treatTwo", 2)}
      </details>
      <details className="more" open={was?.otherKcalKg != null || undefined}>
        <summary>Compare with another food</summary>
        <div className="feed-grid"><Num f={f} k="otherKcalKg" label="The other food’s calories in a kilogram" hint="Shows how much of it would take the main food’s place. Never both." /></div>
      </details>
      <Words f={f} k="vet" label="What your vet said (optional)" hint="About the dog’s feeding only." max={VET_MAX} area />
      <div aria-live="polite"><h3 className="feed-h">This works out to</h3><Result p={p} s={s} /></div>
      {edit.said}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={edit.busy}>{edit.busy ? "Saving…" : "Save the plan"}</button>
        {!first && <button type="button" className="btn-line" disabled={edit.busy} onClick={onDone}>Cancel</button>}
      </div>
    </form>
  );
}

// ── the two helpers ──────────────────────────────────────────────────────────

function Scale({ kcalKg }: { kcalKg: number | null }) {
  const [grams, setGrams] = useState(false), g = grams && kcalKg !== null;
  return (
    <Section id="plan-scale" title="By weight" fold="Calories at each weight and energy factor.">
      <p className="hint">To see how fast the amount changes with weight. {NOT_ADVICE}</p>
      {kcalKg !== null && (
        <div className="chips feed-chips" role="group" aria-label="Show">
          <button type="button" className="chip" aria-pressed={!g} onClick={() => setGrams(false)}>Calories</button>
          <button type="button" className="chip" aria-pressed={g} onClick={() => setGrams(true)}>Grams of the main food</button>
        </div>
      )}
      <div className="feed-scroll" tabIndex={0} role="region" aria-label="Amounts by weight">
        <table className="feed-scale">
          <thead><tr><th scope="col">Weight</th><th scope="col">At rest</th>{SCALE_FACTORS.map((x) => <th key={x} scope="col">× {x}</th>)}</tr></thead>
          <tbody>
            {SCALE_WEIGHTS.map((lb) => {
              const rest = restingKcal(lb), show = (k: number) => n0(g ? (k * 1000) / kcalKg! : k);
              return <tr key={lb}><th scope="row">{lb} lb</th><td>{show(rest)}</td>{SCALE_FACTORS.map((x) => <td key={x}>{show(rest * x)}</td>)}</tr>;
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

const BATCH_LIMITS = { grams: { min: 1, max: 1_000_000, what: "The batch’s weight" }, kcal: { min: 1, max: 10_000_000, what: "The batch’s calories" }, kcalKg: PLAN_LIMITS.foodKcalKg };
function Batch({ mainKcal }: { mainKcal: number | null }) {
  const f = useForm({ grams: "", kcal: "", kcalKg: "" }), { n, wrong } = numbersIn(f.v, BATCH_LIMITS), b = batchSums(n, mainKcal), bad = Object.values(wrong)[0];
  return (
    <Section id="plan-batch" title="Cooking a batch" fold="How many days a batch lasts.">
      <p className="hint">In place of the main food, with a recipe your vet agreed to. Nothing here is saved.</p>
      <div className="feed-grid">
        <Num f={f} k="grams" label="The whole batch, cooked (grams)" />
        <Num f={f} k="kcal" label="Calories in the whole batch" />
        <Num f={f} k="kcalKg" label="Or calories in a kilogram" hint="Only if you don’t have the line above." />
      </div>
      <div aria-live="polite">
        {bad ? <p className="field-error feed-batch">{bad}</p> : mainKcal === null ? <p className="empty">The plan needs its calories first.</p> : (
          <dl className="facts feed-batch">
            <Fact label="Of the batch a day" sub={b.dayG !== null && `${n1(oz(b.dayG))} oz, for ${kcal(mainKcal)}`}>{b.dayG === null ? "Not yet" : `${n0(b.dayG)} g`}</Fact>
            <Fact label="Whole days it lasts">{b.days === null ? "Not yet" : n0(b.days)}</Fact>
          </dl>
        )}
      </div>
    </Section>
  );
}
