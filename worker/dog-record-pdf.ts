// The record of a dog's training, as a PDF made here in the Worker (Seth and A.J., Dec 24 2026): what a handler can hand to
// an officer, animal control or an insurer after an incident. Only what is on record, and it says what isn't in it.

import { FIRST_PAGE_ADDRESS, note, table } from "./giving-pdf";
import { LOCKUP_JPEG } from "./certificate-images";
import { longDate } from "./certificate-pdf";
import { H, M, Pages, W } from "./pdf-pages";
import { CONTACT_EMAIL } from "../src/legal/links";
import type { DogInsurance } from "../src/lib/dog-tag";
import { minutesText } from "../src/lib/practice";
import type { PracticeWhere } from "../src/lib/training-weather";

export interface DogRecord {
  handler: string; dogName: string; breed: string | null; sex: string | null; born: string | null; microchip: string | null; programId: string | null; placedOn: string | null;
  insurance: DogInsurance;
  passed: { kind: string | null; test: string | null; passedOn: string | null; until: string | null }[];
  training: { kind: string | null; earned: string | null; earnedOn: string | null; until: string | null; startedOn: string | null; endedOn: string | null; hours: number | null }[];
  modules: { n: number; title: string; passedOn: string | null; signedOn: string | null }[];
  papers: { kind: string; what: string | null; dated: string | null; due: string | null }[];
  /** note, where and loggedAt only in the training history (training-history-pdf.ts). */
  sessions: { day: string; minutes: number; skills: string[]; note: string | null; where: PracticeWhere | null; loggedAt: string | null }[];
  /** There are older sessions than these. */
  more: boolean;
  levels: { skill: string; percent: number; setOn: string | null }[];
}

const GREY = "#555555", DARK = "#0D0D0D", RIGHT = W - M;
export const on = (d: string | null) => longDate(d) || "No date on record";
export const plural = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

/** A first page with the red bar, WCF's mark and address, and the title. */
export function firstPage(title: string): Pages {
  const p = new Pages();
  p.redBar();
  p.picture(LOCKUP_JPEG, M, H - 94, 62);
  FIRST_PAGE_ADDRESS.forEach((s, k) => p.right(s, k ? "F1" : "F2", 9, k ? GREY : DARK, RIGHT, H - 44 - k * 13));
  p.y = H - 116;
  p.heading(title, 22, 0);
  return p;
}

export function dogAndHandler(p: Pages, r: DogRecord): void {
  p.heading("The dog and handler", 13);
  p.field("Dog", r.dogName);
  p.field("Breed", r.breed);
  p.field("Sex", r.sex);
  p.field("Date of birth", longDate(r.born));
  p.field("Microchip", r.microchip);
  p.field("WCF dog number", r.programId);
  p.field("Handler", r.handler);
  p.field("Placed on", longDate(r.placedOn));
}

/** Evaluations passed, the dog's training, the handler's modules and the commands: the same in the training history. */
export function trainingOnRecord(p: Pages, r: DogRecord): void {
  p.heading("Evaluations passed", 13);
  if (r.passed.length) {
    table(p, [{ head: "Evaluation", x: M, width: 170 }, { head: "Test", x: M + 180, width: 120 }, { head: "Passed on", x: M + 310, width: 95 }, { head: "Good until", x: M + 412, width: 92 }],
      r.passed.map((x) => [x.kind ?? "Evaluation", x.test ?? "", on(x.passedOn), longDate(x.until)]));
  } else note(p, "None on record.");

  p.heading("Training the dog has had", 13);
  if (r.training.length) {
    table(p, [{ head: "Training", x: M, width: 120 }, { head: "Earned", x: M + 130, width: 150 }, { head: "From and to", x: M + 290, width: 160 }, { head: "Hours", x: RIGHT, width: 40, figure: true }],
      r.training.map((x) => [x.kind ?? "Training", [x.earned, longDate(x.earnedOn), x.until && `good until ${longDate(x.until)}`].filter(Boolean).join(", "),
        [longDate(x.startedOn), longDate(x.endedOn)].filter(Boolean).join(" to "), x.hours === null ? "" : x.hours.toLocaleString("en-US")]));
  } else note(p, "None on record.");

  p.heading("Handler training passed", 13);
  if (r.modules.length) {
    note(p, "Each module ends with a quiz. Some also have a safety statement the handler signs.", 9.5, GREY);
    table(p, [{ head: "Module", x: M, width: 270 }, { head: "Quiz passed on", x: M + 285, width: 105 }, { head: "Statement signed on", x: M + 395, width: 109 }],
      r.modules.map((x) => [`Module ${x.n}: ${x.title}`, on(x.passedOn), longDate(x.signedOn)]));
  } else note(p, "None on record.");

  p.heading("Commands", 13);
  if (r.levels.length) {
    note(p, "How often the dog does each one when asked, in the handler's own judgment. This is not a trainer's sign-off.", 9.5, GREY);
    table(p, [{ head: "Command", x: M, width: 220 }, { head: "Set on", x: M + 240, width: 130 }, { head: "When asked", x: RIGHT, width: 80, figure: true }], r.levels.map((x) => [x.skill, longDate(x.setOn), `${x.percent}%`]));
  } else note(p, "None on record.");
}

/** made: the day it is made, YYYY-MM-DD Eastern. */
export function dogRecordPdf(r: DogRecord, made: string): Uint8Array {
  const title = `Training record: ${r.dogName}`, p = firstPage(title);
  note(p, `Made on ${longDate(made)} from Warriors Choice Foundation's records. It lists the training, sign-offs and training log on record for this dog and handler. To check it, email ${CONTACT_EMAIL}.`);

  dogAndHandler(p, r);

  const ins = r.insurance;
  p.heading("Insurance, as the handler entered it", 13);
  if (ins.insurer || ins.policy) {
    p.field("Company", ins.insurer);
    p.field("Policy number", ins.policy);
    p.field("Phone", ins.phone);
    p.field("Policy ends", longDate(ins.ends));
  } else note(p, "None entered.");

  p.heading("Shots, licenses and insurance papers", 13);
  if (r.papers.length) {
    note(p, "Papers the handler sent to WCF. WCF holds a copy of each.", 9.5, GREY);
    table(p, [{ head: "Paper", x: M, width: 160 }, { head: "For", x: M + 170, width: 130 }, { head: "Dated", x: M + 310, width: 95 }, { head: "Next due", x: M + 412, width: 92 }],
      r.papers.map((x) => [x.kind, x.what ?? "", on(x.dated), longDate(x.due)]));
  } else note(p, "None on record.");

  trainingOnRecord(p, r);

  p.heading("Training log", 13);
  if (r.sessions.length) {
    const first = r.sessions[r.sessions.length - 1].day, minutes = r.sessions.reduce((n, s) => n + s.minutes, 0);
    note(p, `${plural(r.sessions.length, "session")}, ${minutesText(minutes)} in all, from ${longDate(first)} to ${longDate(r.sessions[0].day)}. Logged by the handler.`);
    if (r.more) note(p, "Older sessions are on record too. This list has the newest ones.");
    table(p, [{ head: "Day", x: M, width: 110 }, { head: "Time", x: M + 120, width: 80 }, { head: "Worked on", x: M + 210, width: 294 }], r.sessions.map((s) => [longDate(s.day), minutesText(s.minutes), s.skills.join(", ")]));
  } else note(p, "None on record.");

  p.heading("What this doesn't include", 13);
  note(p, "Only evaluations with a plain pass are listed. Evaluations with any other result, incident reports, staff notes and vet visits aren't in this document. Ask WCF for those. Something that was never logged isn't here either, which doesn't mean it didn't happen.");
  return p.finish({ title, head: [title, `Made on ${longDate(made)}`], foot: "Warriors Choice Foundation, Inc." });
}
