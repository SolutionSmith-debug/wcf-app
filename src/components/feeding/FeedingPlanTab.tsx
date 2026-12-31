import { useState, type ReactNode } from "react";
import { shortDate } from "../../lib/format";
import { KIND_WORDS, type FoodItem } from "../../lib/dog-foods";
import { clock } from "../../lib/training-weather";
import {
  LB_PER_KG, NOT_ADVICE, PLAN_LIMITS, SCALE_FACTORS, SCALE_WEIGHTS, batchSums, bookSums, foodRef, libraryFood, noExtras, oz, restingKcal, timesOf, type FeedingBook, type FeedingPlan, type PlanSums,
} from "../../lib/feeding";
import { Section } from "../Section";
import { PlanForm, Result } from "./FeedingPlanForm";
import type { Edit } from "./FeedingTracker";
import { Fact, Num, kcal, n0, n1, numbersIn, useForm } from "./fields";

/** The plan now, what it was worked out from, a scale of weights, a batch cooked at home, and the plans before it. */
export function FeedingPlanTab({ name, book, foods, edit }: { name: string; book: Pick<FeedingBook, "plan" | "copy" | "changes" | "earlier">; foods: FoodItem[]; edit: Edit | null }) {
  const { plan } = book;
  /** new = from a new day on, and this one stays under Earlier plans. */
  const [open, setOpen] = useState<"fix" | "new" | null>(plan || !edit ? null : "new");
  const s = bookSums(book, foods), food = plan && libraryFood(plan, foods);
  return (
    <>
      {open !== null && edit ? (
        <Section id="plan" title={open === "fix" ? "Fix this plan" : plan ? "New plan" : `${name}’s first plan`}><PlanForm book={book} foods={foods} fix={open === "fix"} edit={edit} onDone={() => setOpen(null)} /></Section>
      ) : plan && s ? (
        <Section id="plan" title={`Plan since ${shortDate(plan.startsOn)}`}>
          <Result p={plan} s={s} />
          {food?.status === "Approved" && foodRef(food) !== plan.foodRef && <p className="notice-plain">WCF checked this food&rsquo;s label again after this plan was made. The plan keeps the numbers it had.{edit && " Compare them with your bag, then fix the plan if they changed."}</p>}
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
      {plan && s && open === null && <Scale kcalKg={s.mainG === null ? null : plan.foodKcalKg} />}
      {plan && s && open === null && <Batch mainKcal={s.mainKcal} />}
      {book.earlier.length > 0 && open === null && (
        <Section id="plan-before" title="Earlier plans" count={book.earlier.length} fold={`The last one started ${shortDate(book.earlier[0].startsOn)}.`}>
          <table className="dtable">
            <thead><tr><th scope="col">From</th><th scope="col">Main food</th><th scope="col">Calories a day</th><th scope="col">Grams a day</th></tr></thead>
            <tbody>{book.earlier.map((e) => <tr key={e.startsOn}><td data-label="From">{shortDate(e.startsOn)}</td><td data-label="Main food">{e.food ?? "Not filled in"}</td><td data-label="Calories a day">{e.kcal === null ? "Not worked out" : n0(e.kcal)}</td><td data-label="Grams a day">{e.mainG === null ? "Not worked out" : n0(e.mainG)}</td></tr>)}</tbody>
          </table>
        </Section>
      )}
      {book.changes.length > 0 && open === null && (
        <Section id="plan-changes" title="Changes to this plan" count={book.changes.length} fold={`The last one was on ${shortDate(book.changes[0].at)}.`}>
          <table className="dtable">
            <caption className="sr-only">What this plan said before each change</caption>
            <thead><tr><th scope="col">Changed on</th><th scope="col">Calories a day before</th><th scope="col">Grams a day before</th></tr></thead>
            <tbody>{book.changes.map((c, i) => <tr key={i}><td data-label="Changed on">{shortDate(c.at)}</td><td data-label="Calories a day before">{c.kcal === null ? "Not worked out" : n0(c.kcal)}</td><td data-label="Grams a day before">{c.mainG === null ? "Not worked out" : n0(c.mainG)}</td></tr>)}</tbody>
          </table>
        </Section>
      )}
    </>
  );
}

// ── what it was worked out from ──────────────────────────────────────────────

const yes = (x: boolean | null, a: string, b: string) => (x === null ? "" : x ? a : b);
function From({ p, s }: { p: FeedingPlan; s: PlanSums }) {
  const lb = (n: number) => `${n1(n)} lb (${n1(n / LB_PER_KG)} kg)`;
  const treat = (name: string | null, g: number | null, k: number | null, inMain: boolean | null) => (g === null ? null : `${name === null ? "" : `${name}, `}${n0(g)} g${k === null ? "" : `, ${n0(k)} calories a kilogram`}${yes(inMain, ", out of the main food", ", on top of the main food")}`);
  const rows: [string, ReactNode][] = [
    ["Life stage", p.stage], ["Weight", p.weightLb !== null && lb(p.weightLb)], ["Goal weight", p.goalLb !== null && lb(p.goalLb)], ["Weight your vet said to use", p.vetWeightLb !== null && lb(p.vetWeightLb)],
    ["Body condition", p.body !== null && `${p.body} of 9`], ["Muscle", p.muscle], ["Work", p.workload], ["Calories at rest", s.resting !== null && n0(s.resting)],
    ["Energy factor", p.factor !== null && (p.vetKcal === null ? p.factor : `${p.factor} (not used: your vet gave a number)`)], ["Calories a day from your vet", p.vetKcal !== null && n0(p.vetKcal)],
    ["Main food", p.food], ["Kind of food", p.foodKind && KIND_WORDS[p.foodKind]], ["Its calories in a kilogram", p.foodKcalKg !== null && n0(p.foodKcalKg)], ["Complete for this life stage", yes(p.complete, "Yes, by its label", "No")],
    ["Meals a day", p.meals], ["Meal times", timesOf(p).map(clock).join(", ")],
    ["Besides the main food", noExtras(p) && "Nothing"], ["Supplements and toppers", p.supplement], ["Their calories", p.supplementKcal !== null && !noExtras(p) && n0(p.supplementKcal)],
    ["Training food 1", treat(p.treatOne, p.treatOneG, p.treatOneKcalKg, p.treatOneInMain)], ["Training food 2", treat(p.treatTwo, p.treatTwoG, p.treatTwoKcalKg, p.treatTwoInMain)], ["Other reward calories", p.rewardKcal !== null && !noExtras(p) && n0(p.rewardKcal)],
    ["The other food instead", s.otherG !== null && `${n0(s.otherG)} g a day in place of the main food (${n0(p.otherKcalKg!)} calories a kilogram)`], ["Your vet looked at this plan", p.vetOn !== null && shortDate(p.vetOn)], ["What your vet said", p.vet],
  ];
  return <dl className="dog-facts">{rows.filter(([, v]) => v !== null && v !== false && v !== "").map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl>;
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
        {bad ? <p className="field-error feed-batch">{bad}</p> : mainKcal === null ? <p className="empty">The plan has no amount yet.</p> : (
          <dl className="facts feed-batch">
            <Fact label="Of the batch a day" sub={b.dayG !== null && `${n1(oz(b.dayG))} oz, for ${kcal(mainKcal)}`}>{b.dayG === null ? "Not yet" : `${n0(b.dayG)} g`}</Fact>
            <Fact label="Whole days it lasts">{b.days === null ? "Not yet" : n0(b.days)}</Fact>
          </dl>
        )}
      </div>
    </Section>
  );
}
