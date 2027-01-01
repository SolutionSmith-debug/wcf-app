// The Resiliency Program's measured results on Development > Grants (Seth, Dec 31 2026: "a documentation or a section showing the real improvements
// of the resiliency program, as those are real measured results"): what changed for the people who answered the same questionnaires at intake and
// again later. Salesforce works the numbers out by the rule of the public results page (WCF_GrantFacts, WCF_PublicResults), so what goes into a grant
// is what a funder reads on the website. The words are made here, for the page and for the one-page PDF (worker/grant-results-pdf.ts).
// "Improved" means moved the better way, by any amount: never a clinical cut-off. What got worse is said like what got better.

/** The website's page with the same numbers. */
export const RESULTS_PAGE = "https://warriorschoice.org/resiliency-program-results/";
export const RESULTS_FILE = "WCF-Resiliency-Program-results.pdf";

interface Area {
  /** The website's name for it, what it is about, and how it reads after "improved on". Then the questionnaire, short and in full, and its scale. */
  label: string; about: string; said: string;
  tool: string; name: string; min: number; max: number; up: boolean; digits: 1 | 2;
}
/** In the website's order. The keys are WCF_PublicResults.MEASURES, and a higher score is better where it says up. */
export const RESULT_AREAS = {
  ptsd: { label: "PTSD symptoms", about: "How much trauma-related stress gets in the way of daily life", said: "PTSD symptoms", tool: "PCL-5", name: "PTSD Checklist for DSM-5", min: 0, max: 80, up: false, digits: 1 },
  wellbeing: { label: "Well-being", about: "Mood, energy, rest and interest in everyday life", said: "overall well-being", tool: "WHO-5", name: "World Health Organization-Five Well-Being Index", min: 0, max: 100, up: true, digits: 1 },
  regulation: { label: "Emotional regulation", about: "Difficulty managing strong emotions", said: "managing strong emotions", tool: "DERS-18", name: "Difficulties in Emotion Regulation Scale, 18 items", min: 18, max: 90, up: false, digits: 1 },
  resilience: { label: "Resilience", about: "Adapting and bouncing back under pressure", said: "resilience", tool: "CD-RISC-10", name: "Connor-Davidson Resilience Scale, 10 items", min: 0, max: 40, up: true, digits: 1 },
  support: { label: "Recognized support", about: "Feeling supported by family, friends and others", said: "feeling supported by family and friends", tool: "MSPSS", name: "Multidimensional Scale of Perceived Social Support", min: 1, max: 7, up: true, digits: 2 },
  copingHealthy: { label: "Healthy coping", about: "Constructive ways of handling stress", said: "healthy ways of coping", tool: "Brief COPE", name: "Brief COPE", min: 1, max: 4, up: true, digits: 2 },
  copingUnhealthy: { label: "Unhelpful coping", about: "Avoidance and other habits that make stress worse", said: "relying less on unhelpful ways of coping", tool: "Brief COPE", name: "Brief COPE", min: 1, max: 4, up: false, digits: 2 },
  anxiety: { label: "Social regulation (worry and tension)", about: "Worry and tension over the last two weeks", said: "worry and tension", tool: "GAD-7", name: "Generalized Anxiety Disorder scale, 7 items", min: 0, max: 21, up: false, digits: 1 },
} as const satisfies Record<string, Area>;
export type ResultArea = keyof typeof RESULT_AREAS;
export const resultArea = (k: ResultArea): Area => RESULT_AREAS[k];

/** One area: n people, their average at intake and at their latest check-in, and the share of them who improved, in percent. */
export interface ResultRow { key: ResultArea; n: number; start: number; latest: number; improved: number }
/** people: answered at intake and again later. Everything about fewer than 5 people is null or left out. */
export interface ProgramResults {
  people: number | null;
  /** Answered at intake, whether or not they have since. */
  started: number | null;
  /** How many of the people also have a service dog from WCF. */
  withDog: number | null;
  /** "2026-03": the month of the earliest and the latest answers, and about how many weeks lay between a person's two. */
  start: string | null; end: string | null; weeks: number | null;
  areas: ResultRow[];
}
/** practice: a Salesforce sandbox, where the people are made up. results: null when Salesforce couldn't work them out. */
export interface ProgramResultsPage { asOf: string; today: string; practice: boolean; results: ProgramResults | null }
/** Results with something to show. */
export type Measured = ProgramResults & { people: number };
export const isMeasured = (r: ProgramResults | null | undefined): r is Measured => !!r && r.people !== null && r.areas.length > 0;

// ── in words ─────────────────────────────────────────────────────────────────

const whole = (x: number): string => x.toLocaleString("en-US");
const people = (x: number): string => `${whole(x)} ${x === 1 ? "person" : "people"}`;
/** An average as the website shows it: 33.5, and 41 rather than 41.0. */
export const average = (k: ResultArea, v: number): string => String(Number(v.toFixed(resultArea(k).digits)));
/** Points gained since intake: above 0 is better, whichever way the questionnaire counts. */
export const gained = ({ key, start, latest }: ResultRow): number => Number((resultArea(key).up ? latest - start : start - latest).toFixed(resultArea(key).digits)) || 0;
/** Where an average sits between the worst possible (0) and the best possible (1). */
export function toBest(k: ResultArea, v: number): number {
  const { min, max, up } = resultArea(k), f = (v - min) / (max - min);
  return up ? f : 1 - f;
}
/** "9.7 points better", "0.2 points worse", "No change". */
export function changeWords(r: ResultRow): string {
  const g = gained(r), by = average(r.key, Math.abs(g));
  return g === 0 ? "No change" : `${by} ${by === "1" ? "point" : "points"} ${g > 0 ? "better" : "worse"}`;
}
/** "0 to 80, lower is better". */
export const scaleWords = (k: ResultArea): string => `${resultArea(k).min} to ${resultArea(k).max}, ${resultArea(k).up ? "higher" : "lower"} is better`;
/** "March 2026". */
export const monthName = (m: string): string => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
/** "about 7 weeks", "about 4 months". */
export function gapWords(weeks: number): string {
  if (weeks < 10) return `about ${weeks === 1 ? "1 week" : `${weeks} weeks`}`;
  return `about ${Math.round(weeks / 4.345)} months`;
}
/** ", between March 2026 and December 2026". Empty where the months aren't known. */
const between = (r: ProgramResults): string => (!r.start || !r.end ? "" : r.start === r.end ? `, in ${monthName(r.start)}` : `, between ${monthName(r.start)} and ${monthName(r.end)}`);

/** One area, ready to paste. Says how many people where it is asked to, or where it isn't everyone. */
export function rowWords(r: ResultRow, of?: number): string {
  const a = resultArea(r.key);
  return `${a.label}, ${a.tool}: ${r.improved}% ${r.n === of ? "" : `of ${people(r.n)} `}improved. Average ${average(r.key, r.start)} at intake and ${average(r.key, r.latest)} at the latest check-in (${scaleWords(r.key)}).`;
}
/** Who was measured, and when. */
export const whoWords = (r: Measured): string => `${people(r.people)} in the Resiliency Program answered the same questionnaires at intake and again at a later check-in${between(r)}.`;
/** The results as a list, a line for each area. */
export const resultsWords = (r: Measured): string => [whoWords(r), ...r.areas.map((a) => rowWords(a, r.people))].join("\n");

const list = (x: string[]): string => (x.length < 2 ? x.join("") : x.length === 2 ? x.join(" and ") : `${x.slice(0, -1).join(", ")}, and ${x[x.length - 1]}`);
/** For a small box, and for a form's question about outcomes: every area, in one sentence. Never only the best ones. */
export function shortWords(r: Measured): string {
  const same = r.areas.every((a) => a.n === r.people);
  return `${people(r.people)} in the Resiliency Program answered the same questionnaires at intake and again later. ${same ? "Of them" : "Of those who answered each one both times"}, ${list(r.areas.map((a, i) => `${a.improved}%${i ? "" : " improved"} on ${resultArea(a.key).said}`))}.`;
}

/** The questionnaires behind the results, in full, each once. */
export const toolsWords = (r: Measured): string =>
  `Questionnaires: ${[...new Map(r.areas.map((a) => resultArea(a.key)).map((a) => [a.tool, a.name === a.tool ? a.tool : `${a.name} (${a.tool})`])).values()].join("; ")}.`;

/** How it is measured and what the numbers don't show. A funder asks both, so both always go along. */
export function methodWords(r: Measured): { how: string; limits: string } {
  return {
    how: [
      "Participants answer the same validated questionnaires at intake and at each check-in, from the end of the seven-week class up to 24 months later. Each result compares a person\u2019s answers at intake with their latest ones.",
      r.weeks ? `For half of the people, ${gapWords(r.weeks)} or more lay between the two.` : "",
      "Improved means that the score moved the better way, by any amount. Everyone with both answers counts, and both averages are of the same people.",
    ].filter(Boolean).join(" "),
    limits: [
      "These are program outcomes, not a clinical trial: there was no comparison group.",
      r.started && r.started > r.people ? `${people(r.started)} answered at intake. The ones who haven\u2019t answered again yet aren\u2019t in the results.` : "",
      r.withDog ? `${whole(r.withDog)} of the ${people(r.people)} also have a service dog from Warriors Choice Foundation.` : "",
      "Results are for groups only, never for fewer than 5 people. The Resiliency Program is peer support and education, not medical or mental health care.",
    ].filter(Boolean).join(" "),
  };
}
/** Everything at once, for a form with room or an email. */
export function allResults(r: Measured, day: string): string {
  const m = methodWords(r);
  return [`RESILIENCY PROGRAM RESULTS, ${day}`, resultsWords(r), `How it is measured\n${m.how} ${toolsWords(r)}`, `What the numbers don\u2019t show\n${m.limits}`, `The same results are on the website: ${RESULTS_PAGE}`].join("\n\n");
}
