// Made-up participants for localhost with DEV_MOCK=1. Every name and day is invented. The first five are the sample people the rest of the app
// uses, at the same steps as mockIntake and mockPerson; the others are here for the list alone.

import type { TrackKey } from "../src/lib/tracks";
import { sampleDay } from "./member-events";

type Seat = [id: string, name: string, status: string];
const FIVE: Seat = ["a0YSAMPLE000005", "Cohort 5 (sample, in progress)", "Active"], THREE = (status: string): Seat => ["a0YSAMPLE000003", "Cohort 3", status];
interface Told { status?: string; form?: number; intake?: number; twice?: boolean; classes?: Seat[]; dog?: string | true; hasDog?: boolean }

const TOLD: [id: string, name: string, told: Told][] = [
  ["003SAMPLE0000001", "Jordan Reyes", { status: "Awaiting Cohort", form: 12, intake: 2 }],
  ["003SAMPLE0000002", "Dana Whitfield", { status: "Enrolled", form: 110, intake: 100, classes: [FIVE, THREE("Completed")] }],
  ["003SAMPLE0000003", "Marcus Bell", { status: "Assessed", form: 21, intake: 15, dog: "Application Submitted" }],
  ["003SAMPLE0000004", "Alicia Moreno", { status: "Intake Invited", form: 1, dog: "Registration Started" }],
  ["003SAMPLE0000005", "Tom Okafor", { status: "Intake Invited", form: 5, twice: true, dog: "Fee Paid" }],
  ["003SAMPLE0000201", "Alex Porter", { status: "Enrolled", form: 60, intake: 52, classes: [FIVE] }],
  ["003SAMPLE0000202", "Bex Harlan", { status: "Completed", form: 210, intake: 201, classes: [THREE("Completed")] }],
  ["003SAMPLE0000203", "Cole Varga", { status: "Completed", form: 208, intake: 190, classes: [THREE("Completed")], dog: "Approved/Placed", hasDog: true }],
  ["003SAMPLE0000204", "Drew Hale", { status: "Unresponsive", form: 95 }],
  ["003SAMPLE0000205", "Elena Marsh", { status: "Declined", form: 140 }],
  ["003SAMPLE0000206", "Frank Tillery", { classes: [THREE("Withdrawn")] }],
  // On file from before the interest form: no status.
  ["003SAMPLE0000207", "Gina Pruitt", { intake: 400, classes: [["a0YSAMPLE000001", "Cohort 1", "Completed"]] }],
  ["003SAMPLE0000208", "Hank Olsen", { dog: "Interview" }],
  ["003SAMPLE0000209", "Iris Caldwell", { dog: true, hasDog: true }],
  ["003SAMPLE0000210", "Jamie Lund", {}],
  ["003SAMPLE0000211", "Kit Rowan", { status: "Awaiting Cohort", form: 74, intake: 70 }],
  ["003SAMPLE0000212", "Lena Ortiz", { status: "Awaiting Cohort", form: 33, intake: 30 }],
  ["003SAMPLE0000213", "Miles Denton", { status: "Completed", form: 205, intake: 199, classes: [THREE("Completed")] }],
  ["003SAMPLE0000214", "Nora Fitch", { status: "Completed", form: 207, intake: 200, classes: [THREE("Completed")] }],
  ["003SAMPLE0000215", "Owen Baird", { status: "Completed", form: 204, intake: 196, classes: [THREE("Completed")] }],
  ["003SAMPLE0000216", "Priya Nair", { status: "Completed", form: 203, intake: 195, classes: [THREE("Completed")] }],
  ["003SAMPLE0000217", "Quinn Mercer", { status: "Intake Invited", form: 48 }],
  ["003SAMPLE0000218", "Rosa Linden", { status: "Enrolled", form: 61, intake: 55, classes: [FIVE] }],
  ["003SAMPLE0000219", "Sam Whitlock", { status: "Unresponsive", form: 120 }],
  ["003SAMPLE0000220", "Tess Arnold", { status: "Completed", form: 202, intake: 194, classes: [THREE("Completed")] }],
  ["003SAMPLE0000221", "Uri Bennett", { status: "Completed", form: 201, intake: 193, classes: [THREE("Completed")] }],
  ["003SAMPLE0000222", "Vera Holt", { status: "Completed", form: 200, intake: 192, classes: [THREE("Completed")] }],
];

/** As WCF_Participants answers. The Resiliency track isn't shown the dog side, so whoever is only there is missing and "dogs" is named. */
export function sampleParticipants(track: TrackKey | null): unknown {
  const dogs = track === null, on = (n?: number) => (n === undefined ? null : sampleDay(-n));
  return {
    asOf: new Date().toISOString(), closed: dogs ? [] : ["dogs"], more: false,
    people: TOLD.filter(([, , t]) => dogs || t.status || t.classes || t.intake !== undefined).map(([personId, name, t]) => ({
      personId, name, status: t.status ?? null, formOn: on(t.form), intakeOn: on(t.intake), possibleDuplicate: t.twice === true,
      classes: (t.classes ?? []).map(([id, title, status]) => ({ id, name: title, status })),
      dogProgram: dogs && !!t.dog, dogStage: dogs && typeof t.dog === "string" ? t.dog : null, hasDog: dogs && t.hasDog === true,
    })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}
