import "../styles/fitness.css";
import type { ReactNode } from "react";
import { shortDate } from "../lib/format";
import { challengeRule, type FitnessWords } from "../lib/fitness";
import { Icon } from "./Icon";
import { daysAWeek, readPlan } from "../lib/lifting";

/** The number a card leads with, and what it counts. */
function lead(i: FitnessWords): { n: number | null; unit: string } {
  if (i.kind === "Program") {
    const n = readPlan(i.plan ?? "").weeks.length;
    return { n: n || null, unit: n === 1 ? "week" : "weeks" };
  }
  if (i.kind !== "Challenge") return { n: i.minutes, unit: i.minutes === 1 ? "minute" : "minutes" };
  const unit = i.goalType === "Minutes" ? "minute" : i.goalType === "Days" ? "day" : "workout";
  return { n: i.goal, unit: i.goal === 1 ? unit : `${unit}s` };
}
function programFacts(i: FitnessWords): string {
  const weeks = readPlan(i.plan ?? "").weeks;
  return [weeks.length > 0 && daysAWeek(weeks), i.minutes && `About ${i.minutes} minutes`, i.level].filter(Boolean).join(" · ");
}
const facts = (i: FitnessWords): string =>
  i.kind === "Program" ? programFacts(i) : i.kind === "Workout" ? [i.activity, i.level].filter(Boolean).join(" · ")
    : i.kind === "Recipe" ? (i.serves ? `Feeds ${i.serves}` : "") : `${shortDate(i.starts)} to ${shortDate(i.ends)}`;

/**
 * One WCF workout, challenge, recipe or lifting program, in WCF's black and red. Members read it on their Fitness page, and staff see the
 * same card before they show it. children: what this reader can do with it.
 */
export function FitnessCard({ item: i, level = 2, tag, children }: { item: FitnessWords; level?: 2 | 3 | 4; tag?: string; children?: ReactNode }) {
  const H = `h${level}` as const, { n, unit } = lead(i), about = facts(i);
  const recipe = i.kind === "Recipe";
  return (
    <article className="fit-card">
      <header className="fit-face">
        <p className="fit-num"><b>{n?.toLocaleString("en-US") ?? "–"}</b> {unit}</p>
        <div className="fit-name">
          <H className="fit-title">{i.title || "No name yet"}</H>
          {about && <p>{about}</p>}
          {tag && <span className="fit-tag">{tag}</span>}
        </div>
        {!recipe && <span className="fit-mark"><Icon name="dumbbell" size={44} /></span>}
      </header>
      <div className="fit-body">
        <p>{i.about}</p>
        {i.kind === "Challenge" ? <p>{challengeRule(i)}</p> : (
          <details className="fit-how">
            <summary>{recipe ? "Get the recipe" : i.kind === "Program" ? "How it works" : "How to do it"}<span className="sr-only">: {i.title}</span></summary>
            {i.needs.length > 0 && <><p className="fit-sub">{recipe ? "Ingredients" : "What you need"}</p><ul>{i.needs.map((x, k) => <li key={k}>{x}</li>)}</ul></>}
            <p className="fit-sub">{i.kind === "Program" ? "Before you start" : "Steps"}</p>
            <ol>{i.steps.map((x, k) => <li key={k}>{x}</li>)}</ol>
          </details>
        )}
        {children}
      </div>
    </article>
  );
}

/** How far along: a bar, and the same in words. */
export function FitnessBar({ done, goal, text }: { done: number; goal: number; text: string }) {
  return (
    <div className="fit-progress">
      <span className="fit-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.round((done / Math.max(1, goal)) * 100))}%` }} /></span>
      <p>{text}</p>
    </div>
  );
}
