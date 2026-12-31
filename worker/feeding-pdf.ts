// A dog's feeding record as a PDF, for a vet visit (WCF's workbook, Seth, Dec 31 2026): the plan, what came of WCF's look at it, and
// the daily log of the last 7, 30 or 90 days. Made when asked and kept nowhere. Only what someone typed: it says so, leaves blank days
// blank, and never has what the food costs or who at WCF did anything.

import { longDate } from "./certificate-pdf";
import { etToday } from "./handler-data";
import { firstPage, plural } from "./dog-record-pdf";
import { note, table } from "./giving-pdf";
import { M, W } from "./pdf-pages";
import { KIND_WORDS, type FoodItem } from "../src/lib/dog-foods";
import { clock } from "../src/lib/training-weather";
import { LB_PER_KG, NOT_ADVICE, bookSums, dayKcal, dayShare, mealWords, noExtras, oz, review, stateWords, timesOf, type FeedingBook, type FeedingDay, type FeedingPlan, type Share, type Span } from "../src/lib/feeding";

const GREY = "#555555", RIGHT = W - M;
const n0 = (n: number) => Math.round(n).toLocaleString("en-US"), n1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-US");
const lb = (n: number | null) => (n === null ? null : `${n1(n)} lb (${n1(n / LB_PER_KG)} kg)`);
const cal = (n: number | null) => (n === null ? null : `${n0(n)} calories`);
const outOf = (s: Share) => (s.of === 0 ? "Not logged" : `${s.yes} of ${plural(s.of, "day")}`);
/** "Jan 5" in a table's narrow column. */
const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** keeper: whose log it is. */
export interface FeedingRecord { dog: string; keeper: "handler" | "wcf"; book: Pick<FeedingBook, "plan" | "review" | "days">; foods: FoodItem[] }

export function feedingPdf(t: FeedingRecord, span: Span, today: string): Uint8Array {
  const { plan, review: looked, days: all } = t.book, r = review(all, today, span), s = bookSums(t.book, t.foods), days = all.filter((d) => d.day >= r.from && d.day <= r.to);
  const title = `Feeding record: ${t.dog}`, p = firstPage(title);
  p.field("Dog", t.dog);
  p.field("Kept by", t.keeper === "handler" ? "Their handler" : "Warriors Choice Foundation");
  p.field("Days covered", `${longDate(r.from)} to ${longDate(r.to)}`);
  p.field("Days logged", `${days.length} of ${span}`);
  p.field("Made on", longDate(today));
  p.y -= 6;
  note(p, `For a visit to the vet. It is what was typed in the Warriors Choice Foundation app, and nobody has checked it against the dog or the food. ${NOT_ADVICE}`, 9.5, GREY);

  p.heading(plan ? `The plan since ${longDate(plan.startsOn)}` : "The plan", 13);
  if (plan && s) {
    note(p, stateWords(plan, s, longDate));
    p.field("Calories a day", s.target === null ? "Not worked out" : `${n0(s.target)}${plan.vetKcal !== null ? ", from their vet" : plan.factor !== null && s.resting !== null ? ` (${n0(s.resting)} at rest, times ${plan.factor})` : ""}`);
    p.field("Main food a day", s.mainG === null ? "No amount" : `${n0(s.mainG)} g (${n1(oz(s.mainG))} oz)`);
    if (s.mealsG) p.field("Each meal", `${mealWords(s.mealsG)}, ${plural(s.mealsG.length, "meal")} a day${s.rewardsG > 0 ? `, with ${n0(s.rewardsG)} g kept back for rewards` : ""}`);
    if (s.share !== null) p.field("Extras", noExtras(plan) ? "Nothing besides the main food" : `${n0(s.extras!)} calories, ${n1(s.share * 100)}% of the day`);
    for (const [k, v] of facts(plan)) p.field(k, v);
  } else note(p, "No feeding plan on record.");
  const by = looked.steps.find((x) => x.what === looked.state);
  if (looked.state === "Reviewed" && by) note(p, `WCF looked at this plan on ${longDate(etToday(Date.parse(by.at)))}${by.vet ? ` and was told that ${by.vet} agreed with it${by.vetOn ? ` on ${longDate(by.vetOn)}` : ""}` : ""}.`);

  p.heading(`The last ${span} days`, 13);
  if (!days.length) note(p, "Nothing was logged in these days.");
  else {
    note(p, `Averages count only the days that say it. A blank is a blank, never a zero.${days.some((d) => d.open) ? " A day still being logged has no calories yet." : ""}`, 9.5, GREY);
    p.field("Calories a day", r.meanKcal === null ? "Not logged" : `${n0(r.meanKcal)}${r.meanShare === null ? "" : `, ${n0(r.meanShare * 100)}% of the target`}`);
    p.field("Close to the target", `${outOf(r.onTarget)}${r.onTarget.of ? ", within 10% of it" : ""}`);
    p.field("Fresh water all day", outOf(r.water));
    p.field("Formed stool", `${outOf(r.stool)}${r.stool.of ? ", 2 or 3 on the scale of 7" : ""}`);
    p.field("Normal appetite", outOf(r.appetite));
    p.field("Normal recovery", outOf(r.recovery));
    if (r.meanActivity !== null) p.field("Activity a day", `${n0(r.meanActivity)} minutes`);
    if (r.weighIns.length) {
      p.heading("Weigh-ins", 12, 8, false);
      table(p, [{ head: "Day", x: M, width: 110 }, { head: "Weight", x: M + 120, width: 120 }, { head: "Since the one before", x: M + 250, width: 110 }, { head: "Body condition", x: M + 370, width: 70 }, { head: "Muscle", x: M + 446, width: 60 }],
        r.weighIns.map((w) => [longDate(w.day), lb(w.weightLb)!, w.change === null ? "First in these days" : w.change === 0 ? "The same" : `${n1(Math.abs(w.change) * 100)}% ${w.change > 0 ? "up" : "down"}`, w.body === null ? "" : `${w.body} of 9`, w.muscle ?? ""]));
    }
    p.heading("Day by day", 12, 8, false);
    table(p, [
      { head: "Day", x: M, width: 40 }, { head: "Food", x: M + 84, width: 40, figure: true }, { head: "Calories", x: M + 172, width: 84, figure: true }, { head: "Stool", x: M + 206, width: 28, figure: true },
      { head: "Appetite", x: M + 216, width: 54 }, { head: "Active", x: M + 312, width: 40, figure: true }, { head: "Recovery", x: M + 322, width: 48 }, { head: "Water, and notes", x: M + 376, width: RIGHT - M - 376 },
    ], days.map((d) => [short(d.day), d.mainG === null ? "" : `${n0(d.mainG)} g`, eaten(d), d.stool === null ? "" : String(d.stool), d.appetite ?? "", d.activityMin === null ? "" : `${d.activityMin} min`, d.recovery ?? "",
      [d.water === false && "No fresh water all day", d.open && "Still being logged", d.note?.replace(/\s+/g, " ")].filter(Boolean).join(". ")]));
    note(p, "Stool goes from 1 (very hard and dry) to 7 (watery). Calories are what was logged, with the share of that day\u2019s target.", 9, GREY);
  }
  return p.finish({ title, head: [title, `${longDate(r.from)} to ${longDate(r.to)}`], foot: "Warriors Choice Foundation, Inc.  \u00B7  warriorschoice.org" });
}

function eaten(d: FeedingDay): string {
  const k = dayKcal(d), of = dayShare(d);
  return k === null ? "" : `${n0(k)}${of === null ? "" : ` (${Math.round(of * 100)}%)`}`;
}
function facts(p: FeedingPlan): [string, string | null][] {
  const treat = (name: string | null, g: number | null, k: number | null, inMain: boolean | null) =>
    (g === null ? null : [name, `${n0(g)} g`, k !== null && `${n0(k)} calories a kilogram`, inMain !== null && (inMain ? "out of the main food" : "on top of the main food")].filter(Boolean).join(", "));
  return [
    ["Life stage", p.stage], ["Weight", lb(p.weightLb)], ["Goal weight", lb(p.goalLb)], ["Weight from the vet", lb(p.vetWeightLb)], ["Body condition", p.body === null ? null : `${p.body} of 9`], ["Muscle", p.muscle], ["Work", p.workload],
    ["Main food", [p.food, p.foodKind && KIND_WORDS[p.foodKind].toLowerCase(), p.foodKcalKg !== null && `${n0(p.foodKcalKg)} calories a kilogram`].filter(Boolean).join(", ") || null],
    ["Complete for this stage", p.complete === null ? null : p.complete ? "Yes, by its label" : "No"], ["Meal times", timesOf(p).map(clock).join(", ") || null],
    ["Supplements", p.supplement === null ? null : [p.supplement, cal(p.supplementKcal)].filter(Boolean).join(", ")],
    ["Training food 1", treat(p.treatOne, p.treatOneG, p.treatOneKcalKg, p.treatOneInMain)], ["Training food 2", treat(p.treatTwo, p.treatTwoG, p.treatTwoKcalKg, p.treatTwoInMain)], ["Other rewards", noExtras(p) ? null : cal(p.rewardKcal)],
    ["What the vet said", p.vet],
  ];
}
