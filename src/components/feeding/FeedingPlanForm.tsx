import { useState, type FormEvent } from "react";
import { shortDate, todayEt } from "../../lib/format";
import { plusDays } from "../../lib/dog-health";
import { KIND_WORDS, LIBRARY_HINT, MAIN_KINDS, covers, forMain, forTraining, fullName, type Claim, type FoodItem } from "../../lib/dog-foods";
import {
  ADULTS, BLANK_PLAN, EXTRAS_SHARE, FOOD_MAX, HOW_WORKED_OUT, LOG_BACK_DAYS, MEALS_MAX, MUSCLES, PLAN_LIMITS, STAGES, SUPPLEMENT_MAX, VET_MAX, WORKLOADS, bookSums, factorWords, foodRef, handbookFactor, isAdult, mealWords, noExtras, oz, stateWords, timesOf,
  type FeedingBook, type FeedingPlan, type PlanSums,
} from "../../lib/feeding";
import type { Edit } from "./FeedingTracker";
import { BODY, Day, Fact, Num, Pick, Time, Words, YesNo, asTyped, n0, n1, numbersIn, orNull, pct, useForm, yesNo, type Form, type Typed } from "./fields";

/** What a plan works out to, or why there is no amount yet. s: from bookSums for a plan that is running, so a hold shows. */
export function Result({ p, s }: { p: FeedingPlan; s: PlanSums }) {
  return (
    <div className="feed-result">
      <dl className="facts">
        <Fact label="Calories a day" sub={s.target !== null && (p.vetKcal === null ? `Energy factor ${p.factor}` : "From a vet")}>{s.target === null ? "Not yet" : n0(s.target)}</Fact>
        <Fact label="Main food a day" sub={s.mainG !== null && `${n1(oz(s.mainG))} oz`}>{s.mainG === null ? "Not yet" : `${n0(s.mainG)} g`}</Fact>
        <Fact label="Each meal" sub={s.mealsG !== null && `${n1(oz(s.mealsG[0]))} oz, ${s.mealsG.length} a day${s.rewardsG > 0 ? `, with ${n0(s.rewardsG)} g kept back for rewards` : ""}`}>{s.mealsG === null ? "Not yet" : mealWords(s.mealsG)}</Fact>
        <Fact label="Extras" sub={s.share !== null && s.extras! > 0 && `${pct(s.share)} of the day`}>{s.extras === null ? "Not yet" : s.extras === 0 ? "None" : `${n0(s.extras)} cal`}</Fact>
      </dl>
      <p className={s.state === "ready" && s.share! < EXTRAS_SHARE ? undefined : "notice-plain"}><strong>{stateWords(p, s)}</strong></p>
      {s.state === "ready" && <p className="hint">{HOW_WORKED_OUT}</p>}
    </div>
  );
}

const TREATS = ["treatOne", "treatTwo"] as const;
/** The boxes for what is fed besides the main food. "No" to that question is a 0 for all of it, and unanswered is blank. */
const EXTRA_BOXES = ["supplement", "supplementKcal", "rewardKcal", ...TREATS.flatMap((t) => [t, `${t}Ref`, `${t}G`, `${t}KcalKg`, `${t}InMain`] as const)] as const;
const TIMES = Array.from({ length: MEALS_MAX }, (_, i) => `time${i}`);
/** A food picked from the library as it stands there now. null = typed by hand, or picked before its label changed. */
const picked = (ref: string | undefined, foods: FoodItem[]) => foods.find((x) => foodRef(x) === ref) ?? null;

/** The plan in the boxes, and what is wrong with it. */
function read(typed: Typed, foods: FoodItem[]): { p: FeedingPlan; wrong: Typed } {
  const v = typed.extras === "yes" ? typed : { ...typed, ...Object.fromEntries(EXTRA_BOXES.map((k) => [k, typed.extras === "no" && (k === "supplementKcal" || k === "rewardKcal") ? "0" : ""])) };
  const { n, wrong } = numbersIn(v, PLAN_LIMITS), stage = orNull(v.stage) as FeedingPlan["stage"], adult = isAdult(stage) ? (orNull(v.adult) as FeedingPlan["adult"]) : null, lib = picked(v.foodRef, foods);
  const at = TIMES.slice(0, n.meals ?? 0).map((k) => v[k] ?? ""), empty = at.indexOf(""), sorted = [...at].sort();
  if (at.some((t) => t) && empty >= 0) wrong[TIMES[empty]] = "Fill in a time for every meal, or leave them all blank.";
  else if (at.some((t) => t) && new Set(at).size < at.length) wrong[TIMES[at.findIndex((t, i) => at.indexOf(t) < i)]] = "Two meals have the same time.";
  const times = at.length && at.every((t) => t) && new Set(at).size === at.length ? sorted.join(",") : null;
  return {
    p: {
      // An empty box means the handbook's own factor. A dog whose number comes from a vet has none.
      ...n, factor: byVet(stage) ? null : n.factor ?? handbookFactor({ stage, adult }), adult, times, stage, startsOn: orNull(v.startsOn), muscle: orNull(v.muscle) as FeedingPlan["muscle"], workload: orNull(v.workload) as FeedingPlan["workload"], supplement: orNull(v.supplement), vet: orNull(v.vet),
      food: orNull(v.food), foodRef: orNull(v.foodRef), foodKind: orNull(v.foodKind) as FeedingPlan["foodKind"],
      // A checked label says who the food is for. Where that depends on the dog's size, the person says.
      complete: (lib && covers(lib.claim, stage)) ?? yesNo(v.complete),
      treatOne: orNull(v.treatOne), treatOneRef: orNull(v.treatOneRef), treatOneInMain: yesNo(v.treatOneInMain), treatTwo: orNull(v.treatTwo), treatTwoRef: orNull(v.treatTwoRef), treatTwoInMain: yesNo(v.treatTwoInMain),
    },
    wrong,
  };
}
/** A newborn, or a dog that is breeding or nursing: no factor and no amount worked out from a weight. */
const byVet = (stage: FeedingPlan["stage"]) => stage === "Neonate" || stage === "Breeding or nursing";
const CLAIM_WORDS: Record<Claim, string> = {
  "Adult dogs": "for adult dogs", Puppies: "for puppies", "All life stages": "for all life stages", "All life stages, but not large-breed puppies": "for all life stages, but not large-breed puppies", "Not complete": "not a complete food",
};

export function PlanForm({ book, foods, fix, edit, onDone }: { book: Pick<FeedingBook, "plan" | "copy">; foods: FoodItem[]; fix: boolean; edit: Edit; onDone: () => void }) {
  const today = todayEt(), was = book.plan, extras = !was ? "" : noExtras(was) ? "no" : EXTRA_BOXES.some((k) => was[k] !== null) ? "yes" : "";
  const f = useForm({
    ...asTyped({ ...(was ?? BLANK_PLAN), startsOn: fix ? was?.startsOn : today, factor: was && was.factor !== handbookFactor(was) ? was.factor : null }), extras, ...Object.fromEntries(TIMES.map((k, i) => [k, timesOf(was)[i] ?? ""])),
  });
  /** A second training food is asked about only once someone says there is one. */
  const [two, setTwo] = useState(was !== null && EXTRA_BOXES.some((k) => k.startsWith("treatTwo") && was[k] !== null));
  const { p, wrong } = read(two ? f.v : { ...f.v, ...Object.fromEntries(EXTRA_BOXES.filter((k) => k.startsWith("treatTwo")).map((k) => [k, ""])) }, foods), s = bookSums({ plan: p }, foods)!;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (p.startsOn === null) wrong.startsOn = "Pick the day this plan starts.";
    if (p.weightLb === null && !wrong.weightLb) wrong.weightLb = "Type the dog’s weight. The rest can wait.";
    if (f.check(wrong)) void edit.save("plan", { copy: book.copy, plan: p }, "Plan saved.").then((ok) => { if (ok) onDone(); });
  };
  const lib = picked(f.v.foodRef, foods), meals = p.meals ?? 0, nursing = p.stage === "Breeding or nursing";
  return (
    <form className="stack feed-form" noValidate onSubmit={save}>
      {was && <p className="hint">{fix ? "This puts right the plan that is running. Days logged since it started are held against the new numbers." : "The plan until now stays under Earlier plans."}</p>}
      <fieldset className="feed-part">
        <legend>The dog</legend>
        <div className="feed-grid">
          {fix ? null : <Day f={f} k="startsOn" label="Plan starts" min={plusDays(today, -LOG_BACK_DAYS)} max={today} />}
          <Pick f={f} k="stage" label="Life stage" from={STAGES} />
          <Num f={f} k="weightLb" label="Weight (pounds)" />
          <Num f={f} k="goalLb" label="Goal weight (pounds, optional)" />
          <Pick f={f} k="body" label="Body condition, 1 to 9" from={BODY} />
          <Pick f={f} k="muscle" label="Muscle" from={MUSCLES} />
          <Pick f={f} k="workload" label="Work right now" hint="It doesn’t change the amounts." from={WORKLOADS} />
        </div>
      </fieldset>
      <fieldset className="feed-part">
        <legend>Energy</legend>
        {p.stage === null ? <p className="hint">Pick the life stage first. The energy factor goes by it.</p> : !byVet(p.stage) && (
          <>
            <p className="hint">Calories at rest times the energy factor makes the day&rsquo;s calories.</p>
            <div className="feed-grid">
              {isAdult(p.stage) && <Pick f={f} k="adult" label="Which one is the dog?" hint="If it gains weight easily, pick that one, even when another fits too." from={ADULTS} />}
              {!isAdult(p.stage) && handbookFactor(p) === null ? <Num f={f} k="factor" label="Energy factor" hint="WCF’s handbook has none for this life stage." /> : <Num f={f} k="factor" label="Use another factor (optional)" hint="Blank uses the one from WCF’s handbook." />}
            </div>
            {factorWords(p) && <p className="feed-picked">Energy factor: <strong>{p.factor}</strong>{factorWords(p)!.slice(String(p.factor).length)}.</p>}
          </>
        )}
        <details className="more" open={nursing || (was !== null && (was.vetKcal ?? was.vetWeightLb ?? was.vet) !== null) || undefined}>
          <summary>If a vet gave you numbers</summary>
          <div className="feed-grid">
            <Num f={f} k="vetKcal" label={nursing ? "Calories a day from your vet" : "Calories a day from your vet (optional)"} hint={nursing ? undefined : "Used in place of the app’s own."} />
            <Num f={f} k="vetWeightLb" label="Weight your vet said to use (optional)" />
            <Words f={f} k="vet" label="What your vet said (optional)" hint="About the dog’s feeding only." max={VET_MAX} area />
          </div>
        </details>
      </fieldset>
      <fieldset className="feed-part">
        <legend>Main food</legend>
        <FoodPick f={f} part="food" was={was} foods={foods.filter(forMain)} />
        <div className="feed-grid feed-more">
          {!f.v.foodRef && (
            <>
              <Words f={f} k="food" label="Name of the food" max={FOOD_MAX} />
              <Pick f={f} k="foodKind" label="Kind of food" from={MAIN_KINDS.map((k) => [k, KIND_WORDS[k]] as const)} />
              <Num f={f} k="foodKcalKg" label="Calories in a kilogram" hint="On the label as kcal/kg." />
            </>
          )}
          {(!lib || covers(lib.claim, p.stage) === null) && <YesNo f={f} k="complete" label="Does the label say it’s complete and balanced for this dog’s life stage?" hint={lib ? `This one is ${CLAIM_WORDS[lib.claim]}.` : undefined} no="No, or I can’t tell" />}
          <Num f={f} k="meals" label="Meals a day" whole />
        </div>
        {meals > 0 && <div className="feed-grid feed-more feed-times">{TIMES.slice(0, meals).map((k, i) => <Time key={k} f={f} k={k} label={`Meal ${i + 1}${i ? "" : " (time, optional)"}`} />)}</div>}
      </fieldset>
      <fieldset className="feed-part">
        <legend>Besides the main food</legend>
        <div className="feed-grid"><YesNo f={f} k="extras" label="Does the dog get treats, toppers, supplements or training food?" /></div>
        {f.v.extras === "yes" && (
          <>
            <div className="feed-grid feed-more">
              <Words f={f} k="supplement" label="Supplements and toppers" hint="What, and how much." max={SUPPLEMENT_MAX} />
              <Num f={f} k="supplementKcal" label="Their calories a day" hint="0 if none." />
              <Num f={f} k="rewardKcal" label="Other reward calories a day" hint="0 if none." />
            </div>
            {TREATS.slice(0, two ? 2 : 1).map((t, i) => (
              <fieldset key={t} className="feed-part">
                <legend>{two ? `Training food ${i + 1}` : "Training food"}</legend>
                <FoodPick f={f} part={t} was={was} foods={foods.filter(forTraining)} />
                <div className="feed-grid feed-more">
                  {!f.v[`${t}Ref`] && <Words f={f} k={t} label="Name (optional)" max={FOOD_MAX} />}
                  <Num f={f} k={`${t}G`} label="Grams a day" />
                  {!f.v[`${t}Ref`] && <Num f={f} k={`${t}KcalKg`} label="Calories in a kilogram" hint="Only if it’s on top." />}
                  <YesNo f={f} k={`${t}InMain`} label="Where does it come from?" yes="Out of the main food" no="On top of it" />
                </div>
              </fieldset>
            ))}
            <p className="row-actions"><button type="button" className="link-btn" onClick={() => setTwo(!two)}>{two ? "Only one training food" : "Add a second training food"}</button></p>
          </>
        )}
      </fieldset>
      <details className="more" open={was?.otherKcalKg != null || undefined}>
        <summary>Compare with another food</summary>
        <div className="feed-grid"><Num f={f} k="otherKcalKg" label="The other food’s calories in a kilogram" hint="Shows how much of it would take the main food’s place. Never both." /></div>
      </details>
      <div aria-live="polite"><h3 className="feed-h">This works out to</h3><Result p={p} s={s} /></div>
      {edit.said}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={edit.busy}>{edit.busy ? "Saving…" : "Save the plan"}</button>
        {was && <button type="button" className="btn-line" disabled={edit.busy} onClick={onDone}>Cancel</button>}
      </div>
    </form>
  );
}

/** One food of the plan: from WCF's library, whose label numbers are copied into the plan, or typed by hand. */
function FoodPick({ f, part, was, foods }: { f: Form; part: "food" | (typeof TREATS)[number]; was: FeedingPlan | null; foods: FoodItem[] }) {
  const k = `${part}Ref`, now = f.v[k] ?? "", item = picked(now, foods), had = was?.[`${part}Ref`] ?? null, old = had !== null && !foods.some((x) => foodRef(x) === had);
  if (!foods.length && !had) return null;
  const set = (ref: string) => {
    const x = picked(ref, foods), back = ref !== "" && ref === had && was ? asTyped(was) : null;
    f.set(k, ref);
    if (x) { f.set(part, fullName(x)); f.set(`${part}KcalKg`, String(x.kcalKg)); if (part === "food") { f.set("foodKind", x.kind); f.set("complete", ""); } }
    else if (back) for (const key of [part, `${part}KcalKg`, ...(part === "food" ? ["foodKind", "complete"] : [])]) f.set(key, back[key]);
  };
  const facts = item ? `${n0(item.kcalKg!)} calories in a kilogram. ${KIND_WORDS[item.kind]}, ${CLAIM_WORDS[item.claim]}.${item.checkedOn ? ` Label checked ${shortDate(item.checkedOn)}.` : ""}`
    : now ? `${n0(Number(f.v[`${part}KcalKg`]))} calories in a kilogram, as this plan has it. WCF’s list has changed since.` : null;
  return (
    <>
      <Pick f={{ ...f, set: (_, to) => set(to) }} k={k} label="Pick a food WCF has checked" hint={part === "food" ? LIBRARY_HINT : undefined} blank="Not on the list: type it in"
        from={[...foods.map((x) => [foodRef(x), fullName(x)] as const), ...(old ? [[had, `${was?.[part] ?? "The food"} (as in this plan)`] as const] : [])]} />
      {facts && <p className="hint feed-picked">{facts}</p>}
    </>
  );
}
